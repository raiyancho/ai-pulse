"""Rolling correlations on weekly returns.

corr_weekly(a, b, weeks=13) at date t:
  sample both price series as of t, t-7d, t-14d, ..., t-7*weeks days
  (last observation on or before each date), form `weeks` non-overlapping
  7-calendar-day returns, and compute the Pearson correlation.
On Fridays this is exactly a Friday-to-Friday weekly-return correlation; on other
days it is the same construction anchored on that day. Only data dated <= t is used.
"""

from __future__ import annotations

import numpy as np
import pandas as pd


def _asof_matrix(s: pd.Series, index: pd.DatetimeIndex, lags_days: list[int]) -> np.ndarray:
    s = s.dropna().sort_index()
    s = s[~s.index.duplicated(keep="last")]
    out = np.full((len(index), len(lags_days)), np.nan)
    for j, lag in enumerate(lags_days):
        targets = index - pd.Timedelta(days=lag)
        pos = s.index.searchsorted(targets, side="right") - 1
        ok = pos >= 0
        out[ok, j] = s.values[pos[ok]]
    return out


def weekly_returns_matrix(s: pd.Series, index: pd.DatetimeIndex, weeks: int) -> np.ndarray:
    lags = [7 * k for k in range(weeks + 1)]
    px = _asof_matrix(s, index, lags)
    return px[:, :-1] / px[:, 1:] - 1.0  # column k = return over (t-7(k+1), t-7k]


def corr_weekly(a: pd.Series, b: pd.Series, weeks: int = 13) -> pd.Series:
    a = a.dropna().sort_index()
    b = b.dropna().sort_index()
    idx = a.index.intersection(b.index)
    if len(idx) == 0:
        return pd.Series(dtype=float)
    start_ok = max(a.index[0], b.index[0]) + pd.Timedelta(days=7 * weeks)
    idx = idx[idx >= start_ok]
    ra = weekly_returns_matrix(a, idx, weeks)
    rb = weekly_returns_matrix(b, idx, weeks)
    ma = ra - np.nanmean(ra, axis=1, keepdims=True)
    mb = rb - np.nanmean(rb, axis=1, keepdims=True)
    num = np.nansum(ma * mb, axis=1)
    den = np.sqrt(np.nansum(ma ** 2, axis=1) * np.nansum(mb ** 2, axis=1))
    with np.errstate(invalid="ignore", divide="ignore"):
        c = num / den
    complete = ~(np.isnan(ra).any(axis=1) | np.isnan(rb).any(axis=1))
    c[~complete] = np.nan
    return pd.Series(c, index=idx).dropna()


def relative_return(a: pd.Series, b: pd.Series, days: int) -> pd.Series:
    """Return of a minus return of b over the trailing `days` calendar days (percentage points)."""
    from .technicals import pct_change_days

    ra = pct_change_days(a, days)
    rb = pct_change_days(b, days)
    idx = ra.index.intersection(rb.index)
    return (ra.reindex(idx) - rb.reindex(idx)).dropna()
