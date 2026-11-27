"""Price-based technical calculations.

Conventions
-----------
* Inputs are pandas Series indexed by observation date (DatetimeIndex, sorted).
* Look-backs are in CALENDAR days and use "as-of" lookups (last observation on or
  before t - days), so a 7-day change on a Friday is exactly Friday-to-Friday, and
  holiday-shortened weeks are handled without special cases.
* Every value at date t uses only data dated <= t (no look-ahead).
"""

from __future__ import annotations

import numpy as np
import pandas as pd


def _clean(s: pd.Series) -> pd.Series:
    s = s.dropna()
    s = s[~s.index.duplicated(keep="last")]
    return s.sort_index().astype(float)


def asof_lag(s: pd.Series, days: int) -> pd.Series:
    """For each date t in s.index, the value of s as of (t - days calendar days)."""
    s = _clean(s)
    if s.empty:
        return s
    targets = s.index - pd.Timedelta(days=days)
    pos = s.index.searchsorted(targets, side="right") - 1
    vals = np.where(pos >= 0, s.values[np.clip(pos, 0, None)], np.nan)
    return pd.Series(vals, index=s.index)


def pct_change_days(s: pd.Series, days: int) -> pd.Series:
    """Percent change (x100) versus the value as of `days` calendar days earlier."""
    s = _clean(s)
    prev = asof_lag(s, days)
    first_valid = s.index[0] + pd.Timedelta(days=days)
    out = (s / prev - 1.0) * 100.0
    return out[s.index >= first_valid]


def change_days(s: pd.Series, days: int, scale: float = 1.0) -> pd.Series:
    s = _clean(s)
    prev = asof_lag(s, days)
    first_valid = s.index[0] + pd.Timedelta(days=days)
    out = (s - prev) * scale
    return out[s.index >= first_valid]


def drawdown_from_ath(s: pd.Series) -> pd.Series:
    """Percent below the running maximum (0 at a new high, negative otherwise)."""
    s = _clean(s)
    return (s / s.cummax() - 1.0) * 100.0


def drawdown_window(s: pd.Series, days: int = 365) -> pd.Series:
    """Percent below the max over the trailing `days` calendar days (window (t-days, t])."""
    s = _clean(s)
    peak = s.rolling(f"{days}D").max()
    out = (s / peak - 1.0) * 100.0
    first_valid = s.index[0] + pd.Timedelta(days=days - 1)
    return out[s.index >= first_valid]


def range_pct(high: pd.Series, low: pd.Series, close: pd.Series, days: int = 7) -> pd.Series:
    """(max high - min low) over (t-days, t] as % of the close as of t-days."""
    high, low, close = _clean(high), _clean(low), _clean(close)
    idx = close.index.intersection(high.index).intersection(low.index)
    hi = high.reindex(idx).rolling(f"{days}D").max()
    lo = low.reindex(idx).rolling(f"{days}D").min()
    base = asof_lag(close, days).reindex(idx)
    out = (hi - lo) / base * 100.0
    first_valid = close.index[0] + pd.Timedelta(days=days)
    return out[idx >= first_valid].dropna()


def realized_vol(s: pd.Series, days: int = 91, min_obs: int | None = None, annualization: int = 252) -> pd.Series:
    """Annualized std. dev. (%) of daily log returns over the trailing `days` calendar days."""
    s = _clean(s)
    r = np.log(s / s.shift(1)).dropna()
    min_obs = min_obs or max(10, int(days * 252 / 365 * 0.8))
    out = r.rolling(f"{days}D", min_periods=min_obs).std() * np.sqrt(annualization) * 100.0
    return out.dropna()


def sma(s: pd.Series, window: int) -> pd.Series:
    """Simple moving average over `window` observations (sessions); NaN until full."""
    return _clean(s).rolling(window, min_periods=window).mean()


def pct_above_ma(prices: pd.DataFrame, window: int) -> tuple[pd.Series, pd.Series]:
    """Share (%) of columns whose close is above their own `window`-session SMA.

    prices: DataFrame (dates x tickers) of closes. Each ticker's SMA uses its own
    trading history. A ticker counts toward the denominator on date t only if it has
    a close on t and a full SMA window ending at t.
    Returns (percent series, count-of-valid-tickers series).
    """
    prices = prices.sort_index()
    ma = prices.rolling(window, min_periods=window).mean()
    valid = prices.notna() & ma.notna()
    above = (prices > ma) & valid
    n_valid = valid.sum(axis=1)
    pct = above.sum(axis=1) / n_valid.replace(0, np.nan) * 100.0
    return pct, n_valid


def equal_weight_index(prices: pd.DataFrame, base: float = 100.0) -> pd.Series:
    """Equal-weight, daily-rebalanced index from a price DataFrame (dates x members).

    Daily return = mean of available members' daily returns (members without a
    price on both days are skipped that day).
    """
    prices = prices.sort_index()
    rets = prices.pct_change(fill_method=None)
    daily = rets.mean(axis=1, skipna=True)
    first = prices.dropna(how="all").index.min()
    daily = daily[daily.index > first].fillna(0.0)
    idx = (1.0 + daily).cumprod() * base
    return pd.concat([pd.Series([base], index=[first]), idx]).rename("basket")
