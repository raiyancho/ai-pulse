"""S&P 500 forward P/E and forward EPS growth built bottom-up from Yahoo Finance
consensus estimates for every current constituent (PROXY for FactSet/LSEG figures).

Per company (dual share classes de-duplicated by company name):
  FY1 = consensus EPS for the current, not-yet-reported fiscal year (eps_trend "0y")
  FY2 = consensus EPS for the following fiscal year (eps_trend "+1y")
  (Yahoo's summary `epsCurrentYear` field is stale for some large companies, so the
   detailed EPS-trend table is used for both today's value and history; the summary
   fields are only a fallback when a company has no trend table.)
  NTM EPS = w * FY1 + (1 - w) * FY2,  w = share of FY1 still ahead of the date (0..1)
  shares  = market cap / price  (company-level, so share classes are not double counted)
Index level:
  forward P/E          = sum(market cap) / sum(shares * NTM EPS)      (negative earnings included)
  forward EPS growth   = sum(shares * FY2) / sum(shares * FY1) - 1    (same consensus basis, x100)

History: Yahoo also reports what the consensus for the same fiscal years was 7, 30, 60
and 90 days ago (`eps_trend`). On the first run those four past points are computed with
the actual closes on those dates; after that one value is recorded per session.
"""

from __future__ import annotations

import json
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pandas as pd

from ..logging_utils import get_logger
from .base import FetchContext, FetchResult, Provider
from .yahoo_client import _setup, download_prices

log = get_logger("consensus")

FIELDS = ["longName", "quoteType", "marketCap", "currentPrice", "regularMarketPrice", "previousClose",
          "epsCurrentYear", "forwardEps", "nextFiscalYearEnd"]
TREND_LAGS = {"7daysAgo": 7, "30daysAgo": 30, "60daysAgo": 60, "90daysAgo": 90}
TREND_COLS = ["current", *TREND_LAGS]


def _num(x):
    try:
        v = float(x)
        return v if np.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def ntm_weight(fy1_end: date | None, asof: date) -> float:
    """Share of the current fiscal year (FY1) that lies ahead of `asof`."""
    if fy1_end is None:
        return 0.0
    return float(min(1.0, max(0.0, (fy1_end - asof).days / 365.25)))


def company_rows(infos: dict[str, dict]) -> pd.DataFrame:
    """One row per company: ticker, name, mcap, price, shares, fy1, fy2, fy1_end."""
    rows = []
    for t, info in infos.items():
        if not info or info.get("quoteType") not in (None, "EQUITY"):
            continue
        price = _num(info.get("currentPrice")) or _num(info.get("regularMarketPrice")) or _num(info.get("previousClose"))
        mcap = _num(info.get("marketCap"))
        if not price or not mcap or price <= 0 or mcap <= 0:
            continue
        nfye = info.get("nextFiscalYearEnd")
        fy1_end = datetime.fromtimestamp(int(nfye), tz=timezone.utc).date() if nfye else None
        rows.append({"ticker": t, "name": info.get("longName") or t, "mcap": mcap, "price": price,
                     "shares": mcap / price, "fy1": _num(info.get("epsCurrentYear")), "fy2": _num(info.get("forwardEps")),
                     "fy1_end": fy1_end})
    df = pd.DataFrame(rows)
    if df.empty:
        return df
    # dual share classes (GOOGL/GOOG, FOXA/FOX, NWSA/NWS) report company-level market caps: keep one
    return df.sort_values("mcap", ascending=False).drop_duplicates("name", keep="first").reset_index(drop=True)


def aggregate(df: pd.DataFrame, asof: date, total_mcap: float | None = None) -> dict:
    """Index-level forward P/E and FY2/FY1 growth from per-company rows."""
    if df.empty:
        return {}
    d = df.copy()
    w = d["fy1_end"].map(lambda e: ntm_weight(e, asof))
    fy1 = d["fy1"].astype(float)
    fy2 = d["fy2"].astype(float)
    d["ntm"] = np.where(fy1.notna() & fy2.notna(), w * fy1 + (1 - w) * fy2, fy2.where(fy2.notna(), fy1))
    ok = d["ntm"].notna()
    out = {"n_companies": int(ok.sum()), "coverage_mcap": float(d.loc[ok, "mcap"].sum() / (total_mcap or d["mcap"].sum()))}
    earn = (d.loc[ok, "shares"] * d.loc[ok, "ntm"]).sum()
    out["fwd_pe"] = float(d.loc[ok, "mcap"].sum() / earn) if earn > 0 else None
    both = fy1.notna() & fy2.notna()
    e1 = (d.loc[both, "shares"] * fy1[both]).sum()
    e2 = (d.loc[both, "shares"] * fy2[both]).sum()
    out["fwd_growth"] = float((e2 / e1 - 1) * 100) if e1 > 0 else None
    out["n_growth"] = int(both.sum())
    return out


class ConsensusProvider(Provider):
    name = "computed_consensus"
    KEYS = {"pe": "computed:SPX_FWD_PE", "growth": "computed:SPX_FWD_EPS_GROWTH"}

    # ---------------------------------------------------------------- inputs
    def _universe(self, today: date) -> list[str]:
        path = self.cfg.path("history_dir") / "spx_constituents.csv"
        if path.exists():
            m = pd.read_csv(path, dtype=str)
            latest = m["last_seen"].max()
            return sorted(m.loc[m["last_seen"] == latest, "ticker"])
        from .breadth import BreadthProvider

        tickers, _ = BreadthProvider(self.cfg, self.http, self.db).get_universe(today)
        return tickers

    def _cache_file(self, today: date):
        return self.cfg.path("cache_dir") / f"consensus_{today.isoformat()}.json"

    def _fetch_infos(self, tickers: list[str], today: date) -> tuple[dict, list[str]]:
        cache = self._cache_file(today)
        if cache.exists() and time.time() - cache.stat().st_mtime < 6 * 3600:
            data = json.loads(cache.read_text())
            if set(tickers) <= set(data):
                return {t: data[t] for t in tickers}, [t for t in tickers if not data.get(t)]
        _setup(self.cfg.path("cache_dir"))
        import yfinance as yf

        def one(t: str) -> tuple[str, dict | None]:
            for attempt in range(3):
                try:
                    info = yf.Ticker(t).info or {}
                    return t, {k: info.get(k) for k in FIELDS}
                except Exception:
                    time.sleep(1.5 * (2 ** attempt))
            return t, None

        with ThreadPoolExecutor(max_workers=4) as pool:
            results = dict(pool.map(one, tickers))
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps(results, default=str))
        return results, [t for t, v in results.items() if not v]

    def _fetch_trends(self, tickers: list[str], today: date) -> dict[str, dict]:
        """{ticker: {column: (FY1, FY2)}} for the current consensus and 7/30/60/90 days ago."""
        cache = self.cfg.path("cache_dir") / f"consensus_trend_{today.isoformat()}.json"
        if cache.exists() and time.time() - cache.stat().st_mtime < 6 * 3600:
            data = json.loads(cache.read_text())
            if set(tickers) <= set(data):
                return {t: data[t] for t in tickers}
        _setup(self.cfg.path("cache_dir"))
        import yfinance as yf

        def one(t: str):
            for attempt in range(3):
                try:
                    tr = yf.Ticker(t).eps_trend
                    if tr is None or tr.empty or "0y" not in tr.index:
                        return t, None
                    return t, {c: (_num(tr.at["0y", c]) if c in tr.columns else None,
                                   _num(tr.at["+1y", c]) if "+1y" in tr.index and c in tr.columns else None)
                               for c in TREND_COLS}
                except Exception:
                    time.sleep(1.5 * (2 ** attempt))
            return t, None

        with ThreadPoolExecutor(max_workers=4) as pool:
            trends = dict(pool.map(one, tickers))
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps(trends))
        return trends

    def _trend_points(self, comp: pd.DataFrame, trends: dict, ctx: FetchContext) -> list[tuple[date, dict]]:
        """One-time backfill: consensus 7/30/60/90 days ago x actual closes on those dates."""
        fields, _ = download_prices(list(comp["ticker"]), ctx.today - timedelta(days=100),
                                    cache_dir=self.cfg.path("cache_dir"), retry_missing=False)
        closes = fields.get("Close", pd.DataFrame())
        points = []
        for lag_name, lag in TREND_LAGS.items():
            target = ctx.end - timedelta(days=lag)
            px_idx = closes.index[closes.index <= pd.Timestamp(target)] if not closes.empty else []
            if len(px_idx) == 0:
                continue
            d_obs = px_idx[-1].date()
            rows = []
            for r in comp.itertuples(index=False):
                tr = trends.get(r.ticker)
                if not tr or r.ticker not in closes.columns:
                    continue
                px = closes.at[px_idx[-1], r.ticker]
                fy1, fy2 = tr[lag_name]
                if pd.isna(px) or (fy1 is None and fy2 is None):
                    continue
                rows.append({**r._asdict(), "fy1": fy1, "fy2": fy2, "mcap": r.shares * float(px), "price": float(px)})
            agg = aggregate(pd.DataFrame(rows), d_obs)
            if agg and len(rows) >= 0.85 * len(comp):
                points.append((d_obs, {**agg, "method": f"Yahoo eps_trend {lag_name} x close {d_obs}"}))
        return points

    # ----------------------------------------------------------------- fetch
    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        try:
            tickers = self._universe(ctx.today)
            infos, failed = self._fetch_infos(tickers, ctx.today)
            comp = company_rows(infos)
            if comp.empty:
                raise RuntimeError("no consensus data returned by Yahoo")
            trends = self._fetch_trends(list(comp["ticker"]), ctx.today)
            now = comp.copy()
            for i, t in enumerate(now["ticker"]):
                cur = (trends.get(t) or {}).get("current")
                if cur and cur[0] is not None:
                    now.at[i, "fy1"], now.at[i, "fy2"] = cur
            agg = aggregate(now, ctx.today)
        except Exception as exc:
            return [FetchResult(k, error=f"{type(exc).__name__}: {exc}") for k in self.KEYS.values()]
        min_cov = self.cfg.settings.get("consensus", {}).get("min_coverage", 0.9)
        responded = 1 - len(failed) / max(1, len(tickers))
        meta = {"n_companies": agg["n_companies"], "n_growth": agg["n_growth"], "tickers_requested": len(tickers),
                "tickers_failed": len(failed), "coverage_mcap": round(agg["coverage_mcap"], 4),
                "n_trend": sum(1 for t in comp["ticker"] if trends.get(t)),
                "method": "Yahoo eps_trend current FY1/FY2 blended to NTM; company-level market caps"}
        if responded < min_cov:
            err = f"only {responded:.0%} of constituents returned consensus data (< {min_cov:.0%})"
            return [FetchResult(k, error=err) for k in self.KEYS.values()]
        points = [(ctx.end, agg, meta)]
        need_backfill = ctx.full or all(self.db.last_obs_date(k) is None for k in self.KEYS.values())
        if need_backfill:
            try:
                for d_obs, a in self._trend_points(comp, trends, ctx):
                    points.append((d_obs, a, {**meta, "n_companies": a["n_companies"], "method": a["method"]}))
            except Exception as exc:
                log.warning(f"consensus history backfill skipped: {type(exc).__name__}: {exc}")
        out = []
        for key, field in ((self.KEYS["pe"], "fwd_pe"), (self.KEYS["growth"], "fwd_growth")):
            rows = [(d, a[field], m) for d, a, m in points if a.get(field) is not None]
            if not rows:
                out.append(FetchResult(key, error=f"could not compute {field}"))
                continue
            dates, vals, metas = zip(*rows)
            out.append(FetchResult(key, self.frame(dates, vals, metas),
                                   source_detail=f"Yahoo consensus, {agg['n_companies']} companies"))
        return out
