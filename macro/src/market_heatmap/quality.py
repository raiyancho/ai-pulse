"""Data-quality classification for every indicator.

status
  OK           latest value is within the row's freshness threshold
  STALE        latest value is older than the threshold (still shown, with a dagger)
  FAILED       an input fetch failed in this run and no fresh stored value exists
  NO_DATA      no observations at all (e.g. snapshot source never collected yet)
  UNAVAILABLE  no lawful/free source (documented in the data dictionary)
flags (semicolon-separated)
  FETCH_ERROR      an input's most recent fetch failed (value may come from storage)
  SUSPECT          latest raw change is implausibly large (robust z-score) - shown, not altered
  LOW_COVERAGE     breadth computed with < warn_coverage of constituents
  MARKET_CLOSED    prediction market closed/resolved; history kept, updates stopped
  HISTORY_NOT_PIT  backfilled with today's vintage / constituents (not point-in-time)
  SNAPSHOT_ONLY    source exposes only current prices; history exists only from first collection
  ARCHIVE_HISTORY  past values come from Internet Archive captures of the same endpoint
"""

from __future__ import annotations

from datetime import date

import pandas as pd

from .calculations.statistics import implausible_changes
from .config import Config
from .database import Database
from .grid import staleness_limits
from .indicators import IndicatorSeries


def self_archive_range(db: Database, key: str) -> tuple[str, str, int] | None:
    r = db.conn.execute("SELECT MIN(obs_date), MAX(obs_date), COUNT(*) FROM observations WHERE series_key=? "
                        "AND meta LIKE '%Internet Archive%'", (key,)).fetchone()
    return (r[0], r[1], int(r[2])) if r and r[2] else None


def build_quality_report(cfg: Config, db: Database, series: dict[str, IndicatorSeries], asof: date,
                         run_errors: dict[str, str] | None = None) -> pd.DataFrame:
    run_errors = run_errors or {}
    zmax = cfg.settings.get("validation", {}).get("max_daily_zscore", 10)
    rows = []
    for ind in cfg.indicators:
        res = series.get(ind.id)
        input_keys = [k for k in ind.inputs.values()]
        raw_keys = []
        for k in input_keys:
            if k.startswith("basket:"):
                raw_keys += [f"yahoo:{t}:adjclose" for t in cfg.baskets[k.split(':', 1)[1]]["members"]]
            else:
                raw_keys.append(k)
        providers = sorted({cfg.series[k].provider for k in raw_keys if k in cfg.series})
        prov_text = "; ".join(cfg.providers.get(p, {}).get("name", p) for p in providers)
        source_ids = ", ".join(sorted({cfg.series[k].id for k in raw_keys if k in cfg.series}))[:300]
        row = {
            "indicator_id": ind.id, "section": ind.section, "label": ind.label, "classification": ind.classification,
            "status": "", "flags": "", "latest_value": None, "unit": ind.unit, "observation_date": None,
            "available_date": None, "retrieval_date": None, "staleness_days": None, "stale_threshold_days": None,
            "provider": prov_text, "source_series": source_ids, "failure_reason": "", "method": ind.method,
            "notes": "",
        }
        if ind.is_unavailable:
            row.update(status="UNAVAILABLE", failure_reason=ind.unavailable_reason)
            rows.append(row)
            continue
        flags = []
        errs = []
        last_retrieved = None
        for k in raw_keys:
            lf = db.last_fetch(k)
            if lf and lf.get("status") != "ok":
                errs.append(f"{k}: {lf.get('error')}")
            if k in run_errors:
                errs.append(f"{k}: {run_errors[k]}")
            r = db.conn.execute("SELECT MAX(retrieved_at) FROM observations WHERE series_key=?", (k,)).fetchone()
            if r and r[0] and (last_retrieved is None or r[0] > last_retrieved):
                last_retrieved = r[0]
            if k in cfg.series and cfg.series[k].frequency == "snapshot":
                flags.append("SNAPSHOT_ONLY")
            meta = db.latest_meta(k)
            if meta.get("low_coverage"):
                flags.append("LOW_COVERAGE")
            if meta.get("stale_universe"):
                flags.append("STALE_UNIVERSE")
            if k.startswith("computed:SPX_PCT"):
                row["notes"] = (f"universe={meta.get('universe_source')}, holdings as of {meta.get('holdings_asof')}, "
                                f"coverage={meta.get('coverage')}, n={meta.get('n_valid')}")
            if k.startswith("openrouter:"):
                arch = self_archive_range(db, k)
                if arch:
                    flags.append("ARCHIVE_HISTORY")
                    row["notes"] = f"{arch[2]} day(s) from Internet Archive captures ({arch[0]} to {arch[1]}); live since then"
            if k in ("computed:SPX_FWD_PE", "computed:SPX_FWD_EPS_GROWTH"):
                row["notes"] = (f"{meta.get('n_companies')} companies, {meta.get('tickers_failed')} tickers without data; "
                                f"{meta.get('method')}")
            if k == "computed:SPX_TTM_EARNINGS_GROWTH":
                row["notes"] = (f"quarter {meta.get('quarter')}: {meta.get('n_companies')} companies "
                                f"({meta.get('coverage')} of constituents), TTM net income ${meta.get('ttm_net_income_bn')}bn")
            if k.startswith("vast:"):
                row["notes"] = f"n_offers={meta.get('n_offers')}, p25={meta.get('p25')}, p75={meta.get('p75')}"
        errs = list(dict.fromkeys(errs))
        if errs:
            flags.append("FETCH_ERROR")
        mkey = ind.extra.get("market_key")
        if mkey:
            m = db.get_market(mkey)
            if m:
                st = (m.get("status") or "").lower()
                if st not in ("active", "open"):
                    flags.append("MARKET_CLOSED")
                row["notes"] = f"status={m.get('status')}; question={m.get('question')}"
        # sources whose backfilled history is today's vintage (revisable data, re-estimated models,
        # or today's index membership) rather than what was known at the time
        if any(k.startswith(("fred:", "eia:", "nyfed:", "nyfed_acm:", "computed:SPX_PCT", "computed:SPX_TTM"))
               for k in raw_keys):
            n_bf = db.conn.execute("SELECT COUNT(*) FROM observations WHERE series_key IN (%s) AND is_backfill=1"
                                   % ",".join("?" * len(raw_keys)), raw_keys).fetchone()[0]
            if n_bf:
                flags.append("HISTORY_NOT_PIT")
        # implausible change on raw inputs' latest observation
        for k in raw_keys:
            s = db.get_series(k)
            if len(s) > 40:
                f = implausible_changes(s.iloc[-300:], z=zmax)
                if bool(f.iloc[-1]):
                    flags.append("SUSPECT")
                    errs.append(f"{k}: latest change {s.iloc[-1] - s.iloc[-2]:+.4g} exceeds {zmax} robust sigma")
                    break
        vals = res.values if res is not None else pd.Series(dtype=float)
        stale_after, _ = staleness_limits(cfg, ind.frequency or "daily", ind)
        row["stale_threshold_days"] = stale_after
        if vals.empty:
            row["status"] = "FAILED" if errs else "NO_DATA"
            row["failure_reason"] = "; ".join(errs) or (res.error if res is not None and res.error else "no observations")
        else:
            od = vals.index[-1].date()
            age = (asof - od).days
            row.update(latest_value=round(float(vals.iloc[-1]), 4), observation_date=od.isoformat(),
                       available_date=(vals.index[-1] + pd.Timedelta(days=res.lag_days)).date().isoformat(),
                       staleness_days=age)
            if age > stale_after:
                row["status"] = "FAILED" if errs else "STALE"
            else:
                row["status"] = "OK"
            row["failure_reason"] = "; ".join(errs)
        row["retrieval_date"] = last_retrieved
        row["flags"] = ";".join(dict.fromkeys(flags))
        rows.append(row)
    return pd.DataFrame(rows)


def summarize(report: pd.DataFrame) -> dict:
    counts = report["status"].value_counts().to_dict()
    return {"total": int(len(report)), **{k: int(v) for k, v in counts.items()},
            "proxy": int((report["classification"] == "PROXY").sum()),
            "exact_or_close": int((report["classification"] == "EXACT_OR_CLOSE").sum())}
