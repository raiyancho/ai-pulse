"""Cell coloring methodology (see docs/methodology.md).

Every colored row has three anchor values (lo, mid, hi):
  * history: p10 / p50 / p90 of the indicator's own trailing `percentile_years`
             of daily values, as of the newest displayed date
  * window:  min / median / max of the values displayed in that heatmap
  * fixed:   explicit thresholds from config (e.g. correlations -0.6/0/0.6)
A value maps linearly to a score in [-1, 1] (lo -> -1, mid -> 0, hi -> +1,
clipped outside), and the score is mapped to a color.

Modes (settings.colors.mode):
  directional  per-row direction: up_good (high = green), down_good (high = red),
               neutral (blue <-> orange, no good/bad meaning). DEFAULT.
  percentile   every row colored by its historical position, low = red, high = green,
               ignoring the economic direction (a mechanical "where in its range" view).
  neutral      every row blue (low) <-> orange (high); intensity = distance from median.
The PNG and the HTML dashboard use exactly the same anchors and colors.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from .calculations.statistics import history_thresholds


@dataclass
class ColorRule:
    scale: str                 # history | window | fixed
    lo: float
    mid: float
    hi: float
    low_color: str
    mid_color: str
    high_color: str

    def score(self, v: float) -> float:
        if v is None or not np.isfinite(v):
            return np.nan
        if v <= self.mid:
            span = self.mid - self.lo
            s = -1.0 if span <= 0 and v < self.mid else (0.0 if span <= 0 else (v - self.mid) / span)
        else:
            span = self.hi - self.mid
            s = 1.0 if span <= 0 else (v - self.mid) / span
        return float(np.clip(s, -1.0, 1.0))

    def color(self, v: float) -> str | None:
        s = self.score(v)
        if not np.isfinite(s):
            return None
        return blend(self.mid_color, self.high_color if s > 0 else self.low_color, abs(s))


def _rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def blend(c0: str, c1: str, t: float) -> str:
    a, b = _rgb(c0), _rgb(c1)
    return "#{:02X}{:02X}{:02X}".format(*(round(x + (y - x) * t) for x, y in zip(a, b)))


def palette_for(direction: str, mode: str, pal: dict) -> tuple[str, str, str]:
    good, mid, bad = pal["good"], pal["mid"], pal["bad"]
    nlo, nhi = pal["neutral_low"], pal["neutral_high"]
    if mode == "neutral":
        return nlo, mid, nhi
    if mode == "percentile":
        return bad, mid, good
    if direction == "up_good":
        return bad, mid, good
    if direction == "down_good":
        return good, mid, bad
    return nlo, mid, nhi


def build_rule(color_cfg: dict, history: pd.Series, displayed: list[float], asof: pd.Timestamp,
               settings: dict) -> ColorRule | None:
    ccfg = settings.get("colors", {})
    mode = ccfg.get("mode", "directional")
    pal = ccfg["palette"]
    hist_cfg = settings.get("history", {})
    direction = color_cfg.get("direction", "neutral")
    scale = color_cfg.get("scale", "history")
    if mode in ("percentile", "neutral"):
        scale = "history"
    anchors = None
    if scale == "fixed" and color_cfg.get("thresholds"):
        lo, mid, hi = (float(x) for x in color_cfg["thresholds"])
        anchors = (lo, mid, hi)
    if scale == "history" and anchors is None:
        anchors = history_thresholds(history, asof, hist_cfg.get("percentile_years", 5),
                                     tuple(ccfg.get("history_quantiles", (0.1, 0.5, 0.9))),
                                     hist_cfg.get("min_obs_for_percentile", 60))
        if anchors is None:
            scale = "window"
    if anchors is None:
        vals = np.array([v for v in displayed if v is not None and np.isfinite(v)])
        if len(vals) < 2 or vals.max() == vals.min():
            return None
        anchors = (float(vals.min()), float(np.median(vals)), float(vals.max()))
        scale = "window"
    lo_c, mid_c, hi_c = palette_for(direction, mode, pal)
    return ColorRule(scale, anchors[0], anchors[1], anchors[2], lo_c, mid_c, hi_c)
