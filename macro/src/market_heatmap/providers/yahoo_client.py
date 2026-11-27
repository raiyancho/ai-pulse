"""Thin, defensive wrapper around yfinance batch downloads.

* timezone cache moved into data/cache (avoids 'database is locked' errors)
* batches are retried with exponential backoff (incl. Yahoo rate limiting)
* tickers missing from a batch are retried one at a time, sequentially
"""

from __future__ import annotations

import time
from datetime import date
from pathlib import Path

import pandas as pd

from ..logging_utils import get_logger

log = get_logger("yahoo")

_tz_cache_set = False


def _setup(cache_dir: Path | None) -> None:
    global _tz_cache_set
    if _tz_cache_set or cache_dir is None:
        return
    import yfinance as yf

    p = cache_dir / "yfinance"
    p.mkdir(parents=True, exist_ok=True)
    try:
        yf.set_tz_cache_location(str(p))
    except Exception:  # pragma: no cover - older/newer yfinance variants
        pass
    _tz_cache_set = True


def _download(tickers: list[str], start: date, threads: bool) -> pd.DataFrame:
    import yfinance as yf

    return yf.download(tickers, start=start.isoformat(), interval="1d", auto_adjust=False, actions=False,
                       progress=False, threads=threads, group_by="column", multi_level_index=True, timeout=30)


def download_prices(tickers: list[str], start: date, *, cache_dir: Path | None = None, batch_size: int = 100,
                    max_retries: int = 3, retry_missing: bool = True, sleep=time.sleep) -> tuple[dict[str, pd.DataFrame], dict[str, str]]:
    """Download daily bars. Returns ({field: DataFrame[date x ticker]}, {ticker: error}).

    Fields: Close (split-adjusted, not dividend-adjusted), Adj Close, High, Low.
    """
    _setup(cache_dir)
    fields = ["Close", "Adj Close", "High", "Low"]
    parts: dict[str, list[pd.DataFrame]] = {f: [] for f in fields}
    errors: dict[str, str] = {}
    tickers = list(dict.fromkeys(tickers))

    def run_batch(batch: list[str], threads: bool) -> pd.DataFrame | None:
        for attempt in range(max_retries + 1):
            try:
                df = _download(batch, start, threads)
                if df is not None and not df.empty:
                    return df
                err = "empty response"
            except Exception as exc:  # yfinance raises a variety of errors, incl. YFRateLimitError
                err = f"{type(exc).__name__}: {exc}"
            if attempt < max_retries:
                delay = 2.0 * (2 ** attempt)
                log.warning(f"yahoo batch ({len(batch)} tickers) failed: {err[:120]}; retry in {delay:.0f}s")
                sleep(delay)
        return None

    def absorb(df: pd.DataFrame, batch: list[str]) -> list[str]:
        missing = []
        for t in batch:
            got = False
            for f in fields:
                if (f, t) in df.columns:
                    col = df[(f, t)].dropna()
                    if not col.empty:
                        parts[f].append(col.rename(t).to_frame())
                        got = got or f == "Close"
            if not got:
                missing.append(t)
        return missing

    def _single(t: str) -> pd.DataFrame | None:
        try:
            df = _download([t], start, threads=False)
            return df if df is not None and not df.empty else None
        except Exception:
            return None

    missing_all: list[str] = []
    for i in range(0, len(tickers), batch_size):
        batch = tickers[i:i + batch_size]
        df = run_batch(batch, threads=True)
        missing_all += batch if df is None else absorb(df, batch)
    for t in missing_all:  # sequential retry of stragglers (single attempt each)
        df = _single(t) if retry_missing else None
        if df is None or absorb(df, [t]):
            errors[t] = "no data returned by Yahoo Finance"
    out = {}
    for f in fields:
        if parts[f]:
            merged = pd.concat(parts[f], axis=1)
            merged = merged.T.groupby(level=0).last().T  # de-duplicate columns from retries
            merged.index = pd.to_datetime(merged.index).tz_localize(None).normalize()
            out[f] = merged.sort_index()
        else:
            out[f] = pd.DataFrame()
    return out, errors
