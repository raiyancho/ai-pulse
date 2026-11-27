"""Statistical helpers: trailing percentiles (no look-ahead), color thresholds,
and implausible-change detection."""

from __future__ import annotations

import numpy as np
import pandas as pd


def trailing_percentile(s: pd.Series, years: float = 5.0, min_obs: int = 20) -> pd.Series:
    """Percentile rank (0-100) of s[t] among observations in (t - years, t].

    Uses the mid-rank convention for ties: (count_below + 0.5 * count_equal) / n.
    Only data dated <= t enters the window, so there is no look-ahead.
    """
    s = s.dropna().sort_index()
    s = s[~s.index.duplicated(keep="last")]
    if s.empty:
        return s
    vals = s.values
    idx = s.index
    window_start = idx - pd.DateOffset(days=int(round(365.25 * years)))
    starts = idx.searchsorted(window_start, side="right")
    out = np.full(len(s), np.nan)
    for i in range(len(s)):
        w = vals[starts[i]:i + 1]
        if len(w) < min_obs:
            continue
        below = np.sum(w < vals[i])
        equal = np.sum(w == vals[i])
        out[i] = (below + 0.5 * equal) / len(w) * 100.0
    return pd.Series(out, index=idx).dropna()


def history_thresholds(s: pd.Series, asof: pd.Timestamp, years: float, quantiles=(0.1, 0.5, 0.9),
                       min_obs: int = 60) -> tuple[float, float, float] | None:
    """Quantiles of s over (asof - years, asof]; None if too little history."""
    s = s.dropna()
    w = s[(s.index > asof - pd.DateOffset(days=int(round(365.25 * years)))) & (s.index <= asof)]
    if len(w) < min_obs:
        return None
    q = np.quantile(w.values, quantiles)
    lo, mid, hi = float(q[0]), float(q[1]), float(q[2])
    if not (hi > lo):
        return None
    return lo, mid, hi


def implausible_changes(s: pd.Series, z: float = 10.0, lookback: int = 260, min_obs: int = 30) -> pd.Series:
    """Flag observations whose change from the prior observation exceeds `z` robust sigmas.

    Sigma is the median absolute deviation (x1.4826) of changes over the previous
    `lookback` observations (excluding the current one). Returns the boolean flag series.
    """
    s = s.dropna().sort_index()
    d = s.diff()
    flags = pd.Series(False, index=s.index)
    vals = d.values
    for i in range(1, len(vals)):
        hist = vals[max(1, i - lookback):i]
        hist = hist[~np.isnan(hist)]
        if len(hist) < min_obs:
            continue
        mad = np.median(np.abs(hist - np.median(hist))) * 1.4826
        if mad <= 0:
            mad = np.std(hist)
        if mad > 0 and abs(vals[i] - np.median(hist)) > z * mad:
            flags.iloc[i] = True
    return flags
