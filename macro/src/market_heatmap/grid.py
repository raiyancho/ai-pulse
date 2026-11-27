"""Builds the heatmap grid (rows = indicators, columns = dates in display order).

For each column date D, a row shows the latest observation with
obs_date <= D and available_date <= D. The cell records the true observation
date; it is flagged STALE when D - obs_date exceeds the row's stale threshold
and shown as N/A when it exceeds max_age (or when nothing qualifies).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

import numpy as np
import pandas as pd

from .coloring import ColorRule, build_rule
from .config import Config, IndicatorDef
from .indicators import IndicatorSeries

OK, STALE, NA, UNAVAILABLE = "ok", "stale", "na", "unavailable"


@dataclass
class Cell:
    value: float | None
    obs_date: date | None
    status: str           # ok | stale | na | unavailable
    color: str | None = None
    carried: bool = False  # daily row whose newest observation predates the column date (not yet published)


@dataclass
class Row:
    ind: IndicatorDef
    cells: list[Cell]
    rule: ColorRule | None
    note: str = ""          # e.g. market closed / resolved


@dataclass
class Grid:
    kind: str                   # daily | weekly
    columns: list[date]         # display order (see settings.display.latest_on)
    rows: list[Row] = field(default_factory=list)
    asof: date | None = None

    def sections(self) -> list[tuple[str, list[Row]]]:
        out: dict[str, list[Row]] = {}
        for r in self.rows:
            out.setdefault(r.ind.section, []).append(r)
        return list(out.items())

    def to_frame(self, what: str = "value") -> pd.DataFrame:
        data = {}
        for r in self.rows:
            data[r.ind.id] = [getattr(c, what) for c in r.cells]
        return pd.DataFrame.from_dict(data, orient="index", columns=[d.isoformat() for d in self.columns])


def staleness_limits(cfg: Config, frequency: str, ind: IndicatorDef | None = None) -> tuple[int, int]:
    """Freshness limits for a row: frequency defaults, raised by any per-series overrides of its inputs."""
    st = cfg.settings.get("staleness", {})
    d = st.get(frequency) or st.get("daily", {"stale_after_days": 4, "max_age_days": 14})
    stale_after, max_age = int(d["stale_after_days"]), int(d["max_age_days"])
    if ind is not None:
        for key in ind.inputs.values():
            sdef = cfg.series.get(key)
            if sdef is not None:
                stale_after = max(stale_after, int(sdef.extra.get("stale_after_days", 0)))
                max_age = max(max_age, int(sdef.extra.get("max_age_days", 0)))
    return stale_after, max_age


def select_cells(series: IndicatorSeries, columns: list[date], stale_after: int, max_age: int,
                 mark_carried: bool = False) -> list[Cell]:
    vals = series.values
    if vals is None or vals.empty:
        return [Cell(None, None, NA) for _ in columns]
    obs = vals.index
    lag = pd.Timedelta(days=max(0, series.lag_days))
    cells = []
    for d in columns:
        # newest observation dated on/before D that had been published by D (obs + lag <= D)
        i = obs.searchsorted(pd.Timestamp(d) - lag, side="right") - 1
        if i < 0:
            cells.append(Cell(None, None, NA))
            continue
        od = obs[i].date()
        age = (d - od).days
        if age > max_age:
            cells.append(Cell(None, od, NA))
        else:
            status = STALE if age > stale_after else OK
            cells.append(Cell(float(vals.iloc[i]), od, status, carried=mark_carried and status == OK and od < d))
    return cells


def build_grid(cfg: Config, series: dict[str, IndicatorSeries], columns: list[date], kind: str,
               include_unavailable: bool = True, market_status: dict[str, dict] | None = None) -> Grid:
    grid = Grid(kind=kind, columns=columns, asof=max(columns) if columns else None)
    market_status = market_status or {}
    for ind in cfg.indicators:
        if ind.is_unavailable:
            if include_unavailable:
                grid.rows.append(Row(ind, [Cell(None, None, UNAVAILABLE) for _ in columns], None, note="unavailable"))
            continue
        s = series.get(ind.id)
        if s is None:
            continue
        stale_after, max_age = staleness_limits(cfg, ind.frequency or "daily", ind)
        cells = select_cells(s, columns, stale_after, max_age, mark_carried=(ind.frequency in ("daily", "snapshot")))
        displayed = [c.value for c in cells if c.value is not None]
        rule = None
        if columns:
            rule = build_rule(ind.color, s.values, displayed, pd.Timestamp(max(columns)), cfg.settings) if displayed else None
        if rule:
            for c in cells:
                c.color = rule.color(c.value) if c.value is not None else None
        note = ""
        mkey = ind.extra.get("market_key")
        if mkey and mkey in market_status:
            st = (market_status[mkey].get("status") or "").lower()
            if st and st not in ("active", "open"):
                res = market_status[mkey].get("result")
                note = f"{st}" + (f": {res}" if res else "")
        grid.rows.append(Row(ind, cells, rule, note))
    return grid
