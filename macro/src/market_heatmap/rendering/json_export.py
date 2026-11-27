"""The dashboard as data, for AI Pulse's Macro tab (ai-pulse-dashboard/scripts/macro-refresh.ts imports it).

Same grids, colors, markers and quality report as market_heatmap.html. Each grid row carries its color rule and,
per cell, the formatted text, the color score in [-1, 1] (so a page can redraw the same scale in another palette:
color = blend(mid, high if score > 0 else low, |score|), as coloring.ColorRule), the observation's age in days
before the column date, and a one-letter status:
  o = ok, c = ok but carried (not yet published for that date, prior observation shown), s = stale,
  n = no observation (N/A), u = unavailable.
Written atomically, so a reader never sees half a file.
"""

from __future__ import annotations

import json
import math
import os
from datetime import date, datetime
from pathlib import Path

import pandas as pd

from ..formatting import fmt_value
from ..grid import NA, STALE, UNAVAILABLE, Grid

VERSION = 1
QUALITY_COLS = ["indicator_id", "section", "label", "classification", "status", "flags", "latest_value", "unit",
                "observation_date", "staleness_days", "stale_threshold_days", "provider", "source_series",
                "failure_reason"]
SOURCE_COLS = ["series_key", "provider_name", "source_series_id", "name", "unit", "frequency", "release_lag_days",
               "n_rows", "first_obs", "last_obs", "last_retrieved", "n_revisions", "revision_policy"]
MARKET_COLS = ["platform", "market_id", "question", "outcome", "status", "result", "close_time", "probability_method",
               "rules"]


def _clean(v):
    """JSON-safe scalar: NaN/NaT -> None, numpy numbers -> Python, dates -> ISO."""
    if v is None:
        return None
    if isinstance(v, (datetime, date, pd.Timestamp)):
        return None if pd.isna(v) else v.isoformat()
    if hasattr(v, "item"):  # numpy scalar
        v = v.item()
    if isinstance(v, float):
        return None if not math.isfinite(v) else v
    return v


def _records(df: pd.DataFrame | None, cols: list[str]) -> list[dict]:
    if df is None or df.empty:
        return []
    return [{k: _clean(r.get(k)) for k in cols} for r in df.to_dict("records")]


def _status(c) -> str:
    if c.status == UNAVAILABLE:
        return "u"
    if c.status == NA or c.value is None:
        return "n"
    if c.status == STALE:
        return "s"
    return "c" if c.carried else "o"


def _grid(grid: Grid) -> dict:
    rows = []
    for r in grid.rows:
        text, score, age, status = [], [], [], []
        for d, c in zip(grid.columns, r.cells):
            st = _status(c)
            shown = st not in ("n", "u")
            text.append(fmt_value(c.value, r.ind.fmt) if shown else None)
            s = r.rule.score(c.value) if (shown and r.rule) else math.nan
            score.append(s if math.isfinite(s) else None)  # full precision: a reader redraws the exact color
            age.append((d - c.obs_date).days if c.obs_date else None)
            status.append(st)
        rule = None
        if r.rule:
            rule = {"scale": r.rule.scale, "lo": r.rule.lo, "mid": r.rule.mid, "hi": r.rule.hi,
                    "low": r.rule.low_color, "midColor": r.rule.mid_color, "high": r.rule.high_color}
        rows.append({"id": r.ind.id, "note": r.note if r.note != "unavailable" else "", "rule": rule,
                     "text": text, "score": score, "age": age, "status": "".join(status)})
    return {"kind": grid.kind, "columns": [d.isoformat() for d in grid.columns], "rows": rows}


def write_json(path: Path, daily: Grid, weekly: Grid, quality: pd.DataFrame, *, notes: list[str],
               generated_at: datetime, palette: dict, color_mode: str, latest_on: str, sections: list[str],
               fixture_mode: bool = False, sources: pd.DataFrame | None = None,
               markets: pd.DataFrame | None = None, curves: list[dict] | None = None) -> Path:
    meta = {r["indicator_id"]: r for r in quality.to_dict("records")}
    indicators = []
    for r in daily.rows:
        ind, m = r.ind, meta.get(r.ind.id, {})
        indicators.append({
            "id": ind.id, "section": ind.section, "label": ind.label, "unit": ind.unit,
            "classification": ind.classification, "frequency": ind.frequency or "daily",
            "direction": ind.color.get("direction", "neutral"), "unavailable": ind.is_unavailable,
            "method": ind.unavailable_reason if ind.is_unavailable else ind.method,
            "provider": _clean(m.get("provider")) or "", "sourceSeries": _clean(m.get("source_series")) or "",
            "why": ind.extra.get("why") or "", "define": ind.extra.get("define") or "",
        })
    doc = {
        "version": VERSION, "generatedAt": generated_at.isoformat(), "asof": max(daily.columns).isoformat() if daily.columns else None,
        "colorMode": color_mode, "latestOn": latest_on, "fixture": fixture_mode, "palette": palette,
        "sections": [s for s in sections if any(i["section"] == s for i in indicators)],
        "indicators": indicators, "daily": _grid(daily), "weekly": _grid(weekly),
        "quality": _records(quality, QUALITY_COLS), "sources": _records(sources, SOURCE_COLS),
        "markets": _records(markets, MARKET_COLS), "notes": notes,
        # Polymarket's GPU rental curves, one per chip (providers/compute_curve.py: export_curves)
        "curves": [{k: ([{m: _clean(x) for m, x in p.items()} for p in v] if k == "months" else _clean(v)) for k, v in c.items()}
                   for c in curves or []],
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, path)
    return path
