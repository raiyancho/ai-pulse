"""Indicator engine: raw series (from SQLite) -> transformed indicator series.

Availability: each indicator value carries an `available_date` = observation
date + the largest `release_lag_days` among its inputs (e.g. EIA weekly stocks
for the week ending Friday become available the following Wednesday). Heatmap
columns only show values whose available_date <= column date, so a snapshot
never displays a statistic before it was actually published.
"""

from __future__ import annotations

from dataclasses import dataclass

import pandas as pd

from .calculations.technicals import equal_weight_index
from .calculations.transforms import apply_transform
from .config import Config, IndicatorDef
from .database import Database
from .logging_utils import get_logger

log = get_logger("indicators")


@dataclass
class IndicatorSeries:
    ind: IndicatorDef
    values: pd.Series          # indexed by obs_date (Timestamp)
    lag_days: int = 0
    error: str | None = None

    @property
    def available(self) -> pd.Series:
        return pd.Series(self.values.index + pd.Timedelta(days=self.lag_days), index=self.values.index)


class SeriesLoader:
    """Caches raw series and equal-weight baskets loaded from the database."""

    def __init__(self, cfg: Config, db: Database):
        self.cfg, self.db = cfg, db
        self._cache: dict[str, pd.Series] = {}

    def get(self, key: str) -> pd.Series:
        if key not in self._cache:
            if key.startswith("basket:"):
                self._cache[key] = self._basket(key.split(":", 1)[1])
            else:
                self._cache[key] = self.db.get_series(key)
        return self._cache[key]

    def _basket(self, name: str) -> pd.Series:
        members = self.cfg.baskets[name]["members"]
        frame = pd.concat({t: self.db.get_series(f"yahoo:{t}:adjclose") for t in members}, axis=1)
        missing = [t for t in members if frame[t].dropna().empty]
        if missing:
            log.warning(f"basket {name}: no data for {missing}; basket uses remaining members")
        frame = frame.drop(columns=missing)
        if frame.empty:
            return pd.Series(dtype=float)
        return equal_weight_index(frame)


def input_lag(cfg: Config, ind: IndicatorDef) -> int:
    lags = [cfg.series[k].release_lag_days for k in ind.inputs.values() if k in cfg.series]
    return max(lags) if lags else 0


def compute_indicator(cfg: Config, loader: SeriesLoader, ind: IndicatorDef) -> IndicatorSeries:
    if ind.is_unavailable:
        return IndicatorSeries(ind, pd.Series(dtype=float), error="UNAVAILABLE")
    try:
        inputs = {name: loader.get(key) for name, key in ind.inputs.items()}
        empty = [ind.inputs[n] for n, s in inputs.items() if s.dropna().empty]
        if empty:
            return IndicatorSeries(ind, pd.Series(dtype=float), input_lag(cfg, ind), error=f"no data for input(s) {empty}")
        values = apply_transform(ind.transform, inputs, ind.params)
        return IndicatorSeries(ind, values, input_lag(cfg, ind))
    except Exception as exc:
        log.error(f"indicator {ind.id} failed: {type(exc).__name__}: {exc}")
        return IndicatorSeries(ind, pd.Series(dtype=float), input_lag(cfg, ind), error=f"{type(exc).__name__}: {exc}")


def compute_all(cfg: Config, db: Database, persist: bool = True) -> dict[str, IndicatorSeries]:
    loader = SeriesLoader(cfg, db)
    out: dict[str, IndicatorSeries] = {}
    for ind in cfg.indicators:
        res = compute_indicator(cfg, loader, ind)
        out[ind.id] = res
        if persist and not ind.is_unavailable and len(res.values):
            frame = pd.DataFrame({"obs_date": res.values.index.date, "value": res.values.values,
                                  "available_date": res.available.dt.date.values if len(res.values) else []})
            db.replace_indicator_values(ind.id, frame)
    n_ok = sum(1 for r in out.values() if r.error is None and len(r.values))
    log.info(f"computed {n_ok}/{len(out)} indicators with data")
    return out
