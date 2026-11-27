"""Config-driven transform registry: turns raw series into heatmap indicator series.

Each transform receives a dict of input Series (keyed as in the indicator's
`inputs`) plus `params`, and returns a Series indexed by observation date in
the indicator's display unit. Unit handling (percent vs bp vs fraction) is
explicit via `scale` parameters in config/indicators.yaml.
"""

from __future__ import annotations

from typing import Callable

import pandas as pd

from . import correlations as corr
from . import statistics as stats
from . import technicals as tech

Transform = Callable[..., pd.Series]


def _level(x: pd.Series, scale: float = 1.0) -> pd.Series:
    return tech._clean(x) * scale


def _spread(a: pd.Series, b: pd.Series, scale: float = 1.0) -> pd.Series:
    """a - b on dates where both exist (b taken as-of a's date if b is lower frequency)."""
    a, b = tech._clean(a), tech._clean(b)
    if a.empty or b.empty:
        return pd.Series(dtype=float)
    b_on_a = b.reindex(a.index.union(b.index)).ffill().reindex(a.index)
    out = (a - b_on_a) * scale
    return out[a.index >= b.index[0]].dropna()


def _ratio(a: pd.Series, b: pd.Series, scale: float = 1.0) -> pd.Series:
    """a / b on a's dates (b taken as-of a's date), times scale."""
    a, b = tech._clean(a), tech._clean(b)
    if a.empty or b.empty:
        return pd.Series(dtype=float)
    b_on_a = b.reindex(a.index.union(b.index)).ffill().reindex(a.index)
    out = a / b_on_a.where(b_on_a != 0) * scale
    return out[a.index >= b.index[0]].dropna()


def _pct_diff(a: pd.Series, b: pd.Series) -> pd.Series:
    """How far a sits above (+) or below (-) b, in percent: (a / b - 1) x 100 on a's dates (b taken as-of a's date)."""
    return (_ratio(a, b) - 1.0) * 100.0


def _rolling_mean(x: pd.Series, days: int = 7, scale: float = 1.0) -> pd.Series:
    """Mean of observations in the trailing `days` calendar days (window (t-days, t])."""
    x = tech._clean(x)
    out = x.rolling(f"{days}D").mean() * scale
    return out[x.index >= x.index[0] + pd.Timedelta(days=days - 1)] if len(x) else out


TRANSFORMS: dict[str, Transform] = {
    "level": lambda x, scale=1.0: _level(x, scale),
    "spread": lambda a, b, scale=1.0: _spread(a, b, scale),
    "ratio": lambda a, b, scale=1.0: _ratio(a, b, scale),
    "pct_diff": lambda a, b: _pct_diff(a, b),
    "rolling_mean": lambda x, days=7, scale=1.0: _rolling_mean(x, days, scale),
    "pct_change": lambda x, days: tech.pct_change_days(x, days),
    "change": lambda x, days, scale=1.0: tech.change_days(x, days, scale),
    "drawdown_ath": lambda x: tech.drawdown_from_ath(x),
    "drawdown_window": lambda x, days=365: tech.drawdown_window(x, days),
    "range_pct": lambda high, low, close, days=7: tech.range_pct(high, low, close, days),
    "realized_vol": lambda x, days=91: tech.realized_vol(x, days),
    "relative_return": lambda a, b, days: corr.relative_return(a, b, days),
    "corr_weekly": lambda a, b, weeks=13: corr.corr_weekly(a, b, weeks),
    "percentile": lambda x, years=5: stats.trailing_percentile(x, years),
}


def apply_transform(name: str, inputs: dict[str, pd.Series], params: dict) -> pd.Series:
    if name not in TRANSFORMS:
        raise KeyError(f"unknown transform {name!r}")
    out = TRANSFORMS[name](**inputs, **(params or {}))
    out = out.dropna()
    out.index = pd.DatetimeIndex(out.index).normalize()
    return out[~out.index.duplicated(keep="last")].sort_index()
