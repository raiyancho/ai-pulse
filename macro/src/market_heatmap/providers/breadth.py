"""S&P 500 breadth: % of constituents above their 50-/200-day moving averages.

Universe: the CURRENT holdings of SPY (State Street's daily holdings file), which
fully replicates the S&P 500. Fallback: Wikipedia's S&P 500 constituent table,
then the last saved list in data/history/spx_constituents.csv.

Survivorship bias: backfilled history is computed with today's members, so
companies removed from the index are missing from past dates. Going forward
each day's value is computed with that day's membership and frozen after
`settle_days`, so the stored series becomes point-in-time from its first run.
The membership log (first/last seen per ticker) is kept in
data/history/spx_constituents.csv for future point-in-time reconstruction.
"""

from __future__ import annotations

import io
from datetime import date, timedelta

import pandas as pd

from ..calculations.technicals import pct_above_ma
from ..logging_utils import get_logger
from .base import FetchContext, FetchResult, Provider
from .yahoo_client import download_prices

log = get_logger("breadth")

SPY_URL = "https://www.ssga.com/us/en/intermediary/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spy.xlsx"
WIKI_URL = "https://en.wikipedia.org/wiki/List_of_S%26P_500_companies"


def parse_spy_holdings(content: bytes) -> tuple[list[tuple[str, str]], str | None, list[str]]:
    """Return ([(yahoo_ticker, name)], as_of_text, skipped_tickers)."""
    raw = pd.read_excel(io.BytesIO(content), header=None)
    asof = None
    hdr = None
    for i in range(min(15, len(raw))):
        first = str(raw.iat[i, 0]).strip()
        if first.lower().startswith("holdings"):
            asof = str(raw.iat[i, 1]).replace("As of", "").strip()
        if first == "Name" and "Ticker" in [str(x).strip() for x in raw.iloc[i].values]:
            hdr = i
            break
    if hdr is None:
        raise ValueError("SPY holdings: header row not found")
    df = raw.iloc[hdr + 1:].copy()
    df.columns = [str(c).strip() for c in raw.iloc[hdr].values]
    df = df[df["Ticker"].notna() & df["Weight"].notna()]
    out, skipped = [], []
    for name, t in zip(df["Name"], df["Ticker"]):
        t = str(t).strip()
        if t in ("", "-", "nan") or t.upper().startswith("CASH"):
            continue
        y = t.replace(".", "-").replace("/", "-")
        if not y.replace("-", "").isalpha():
            skipped.append(t)  # e.g. placeholder identifiers for pending corporate actions
            continue
        out.append((y, str(name).strip()))
    return out, asof, skipped


def parse_wikipedia_constituents(html: str) -> list[tuple[str, str]]:
    tables = pd.read_html(io.StringIO(html), attrs={"id": "constituents"})
    t = tables[0]
    return [(str(s).replace(".", "-"), str(n)) for s, n in zip(t["Symbol"], t["Security"])]


def update_membership_log(path, members: list[tuple[str, str]], today: date) -> pd.DataFrame:
    """Record first/last-seen dates per ticker so index membership can be reconstructed later."""
    t_iso = today.isoformat()
    log_rows: dict[str, dict] = {}
    if path.exists():
        for r in pd.read_csv(path, dtype=str).to_dict("records"):
            log_rows[r["ticker"]] = r
    for tk, nm in members:
        rec = log_rows.setdefault(tk, {"ticker": tk, "name": nm, "first_seen": t_iso, "last_seen": t_iso})
        rec["name"], rec["last_seen"] = nm, t_iso
    df = pd.DataFrame(sorted(log_rows.values(), key=lambda r: r["ticker"]), columns=["ticker", "name", "first_seen", "last_seen"])
    path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(path, index=False)
    return df


class BreadthProvider(Provider):
    name = "computed_breadth"
    KEYS = {50: "computed:SPX_PCT_ABOVE_50DMA", 200: "computed:SPX_PCT_ABOVE_200DMA"}

    def _membership_path(self):
        return self.cfg.path("history_dir") / "spx_constituents.csv"

    def get_universe(self, today: date) -> tuple[list[str], dict]:
        meta: dict = {}
        members: list[tuple[str, str]] = []
        try:
            content = self.http.get_bytes(SPY_URL, min_bytes=5000)
            members, asof, skipped = parse_spy_holdings(content)
            meta.update(universe_source="SPY holdings (State Street)", holdings_asof=asof, skipped_identifiers=skipped)
        except Exception as exc:
            log.warning(f"SPY holdings unavailable ({exc}); trying Wikipedia")
            try:
                html = self.http.get(WIKI_URL).text
                members = parse_wikipedia_constituents(html)
                meta.update(universe_source="Wikipedia S&P 500 constituents table")
            except Exception as exc2:
                log.warning(f"Wikipedia constituents unavailable ({exc2}); using last saved list")
        path = self._membership_path()
        hist = pd.read_csv(path, dtype=str) if path.exists() else pd.DataFrame(columns=["ticker", "name", "first_seen", "last_seen"])
        if not members:
            if hist.empty:
                raise RuntimeError("no S&P 500 constituent list available from any source")
            last = hist["last_seen"].max()
            members = list(zip(hist.loc[hist["last_seen"] == last, "ticker"], hist.loc[hist["last_seen"] == last, "name"]))
            meta.update(universe_source=f"saved membership list (last seen {last}) - STALE", stale_universe=True)
        # update the membership log (first/last seen dates)
        if not meta.get("stale_universe"):
            update_membership_log(path, members, today)
        meta["n_constituents"] = len(members)
        return [m[0] for m in members], meta

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        try:
            tickers, meta = self.get_universe(ctx.today)
        except Exception as exc:
            return [FetchResult(k, error=f"{type(exc).__name__}: {exc}") for k in self.KEYS.values()]
        # 200 sessions ~ 290 calendar days of warm-up before the first value we want
        bcfg = self.cfg.settings.get("breadth", {})
        want_from = min(ctx.starts.get(k, ctx.start) for k in self.KEYS.values())
        want_from = max(want_from, ctx.today - timedelta(days=int(365.25 * bcfg.get("backfill_years", 2)) + 30))
        if not ctx.full:
            want_from = max(want_from, ctx.today - timedelta(days=60))
        dl_start = want_from - timedelta(days=330)
        fields, errors = download_prices(tickers, dl_start, cache_dir=self.cfg.path("cache_dir"))
        closes = fields.get("Close", pd.DataFrame())
        if closes.empty:
            return [FetchResult(k, error="no constituent prices returned by Yahoo") for k in self.KEYS.values()]
        closes = closes[closes.index.date <= ctx.end]
        min_cov, warn_cov = bcfg.get("min_coverage", 0.9), bcfg.get("warn_coverage", 0.98)
        n_total = len(tickers)
        results = []
        for window, key in self.KEYS.items():
            pct, n_valid = pct_above_ma(closes, window)
            cov = n_valid / n_total
            keep = (pct.index.date >= want_from) & (cov >= min_cov).values
            rejected = int(((pct.index.date >= want_from) & (cov < min_cov).values & pct.notna().values).sum())
            pct, cov, n_valid = pct[keep], cov[keep], n_valid[keep]
            metas = [{**{k: v for k, v in meta.items() if k != "skipped_identifiers"}, "n_valid": int(n),
                      "coverage": round(float(c), 4), "low_coverage": bool(c < warn_cov),
                      "missing_tickers": len(errors)} for n, c in zip(n_valid, cov)]
            df = self.frame(pct.index, pct.values, metas)
            res = FetchResult(key, df, source_detail=f"computed from {n_total} constituents ({meta.get('universe_source')})",
                              extra={"rejected_low_coverage": rejected, "missing_tickers": sorted(errors)[:50],
                                     "skipped_identifiers": meta.get("skipped_identifiers", [])})
            results.append(res)
        return results
