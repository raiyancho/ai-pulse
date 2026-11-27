"""PNG heatmap renderer (matplotlib), styled after a classic spreadsheet-built weekly
market heat map: wide label column, compact date columns (order set by display.latest_on),
bold section bands, red/white/green cell fills and small, legible numbers.
"""

from __future__ import annotations

import textwrap
from datetime import datetime
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import Polygon, Rectangle  # noqa: E402

from ..formatting import fmt_value  # noqa: E402
from ..grid import NA, STALE, UNAVAILABLE, Grid  # noqa: E402

FONT_STACK = ["Arial", "Helvetica Neue", "Helvetica", "Liberation Sans", "DejaVu Sans"]

HEADER_BG = "#1F3864"
HEADER_FG = "#FFFFFF"
SECTION_BG = "#D6DCE4"
SECTION_FG = "#1F3864"
GRID_LINE = "#FFFFFF"
LABEL_LINE = "#E3E3E3"
NA_BG = "#F2F2F2"
NA_FG = "#9A9A9A"
TEXT = "#111111"
MUTED = "#555555"
CARRIED = "#3F3F3F"


def render_heatmap(grid: Grid, path: Path, *, title: str, subtitle: str, footnotes: list[str], dpi: int = 200,
                   color_note: str = "") -> Path:
    plt.rcParams["font.family"] = "sans-serif"
    plt.rcParams["font.sans-serif"] = FONT_STACK
    ncol = len(grid.columns)
    sections = grid.sections()
    n_rows = sum(len(rows) for _, rows in sections)

    # ---- geometry (inches) -------------------------------------------------
    label_w = 3.05
    tag_w = 0.30
    col_w = 0.60 if ncol > 18 else 0.66
    row_h = 0.205
    sec_h = 0.235
    hdr_h = 0.42
    title_h = 0.78
    foot_line_h = 0.15
    wrapped = []
    total_w = label_w + tag_w + col_w * ncol
    chars = int(total_w * 22)
    for fn in footnotes:
        wrapped.extend(textwrap.wrap(fn, chars) or [""])
    foot_h = 0.18 + foot_line_h * len(wrapped)
    margin = 0.22
    body_h = hdr_h + n_rows * row_h + len(sections) * sec_h
    W = total_w + 2 * margin
    H = title_h + body_h + foot_h + 2 * margin

    fig = plt.figure(figsize=(W, H), dpi=dpi)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, W)
    ax.set_ylim(H, 0)
    ax.axis("off")
    fig.patch.set_facecolor("white")

    x0 = margin
    y = margin
    # ---- title block ---------------------------------------------------------
    ax.text(x0, y + 0.30, title, fontsize=17, fontweight="bold", color=HEADER_BG, va="baseline")
    ax.text(x0, y + 0.56, subtitle, fontsize=8.6, color=MUTED, va="baseline")
    if color_note:
        ax.text(x0 + total_w, y + 0.56, color_note, fontsize=7.2, color=MUTED, va="baseline", ha="right")
    y += title_h

    # ---- column header -------------------------------------------------------
    ax.add_patch(Rectangle((x0, y), total_w, hdr_h, facecolor=HEADER_BG, edgecolor="none"))
    ax.text(x0 + 0.08, y + hdr_h / 2, "Indicator", fontsize=8.2, fontweight="bold", color=HEADER_FG, va="center")
    for j, d in enumerate(grid.columns):
        cx = x0 + label_w + tag_w + j * col_w + col_w / 2
        top = d.strftime("%a") if grid.kind == "daily" else "Wk"
        ax.text(cx, y + hdr_h * 0.34, top, fontsize=6.3, color="#C9D3E6", ha="center", va="center")
        ax.text(cx, y + hdr_h * 0.70, f"{d.month}/{d.day}", fontsize=7.8, fontweight="bold", color=HEADER_FG,
                ha="center", va="center")
    y += hdr_h

    # ---- body ------------------------------------------------------------------
    for sec_name, rows in sections:
        ax.add_patch(Rectangle((x0, y), total_w, sec_h, facecolor=SECTION_BG, edgecolor="none"))
        ax.text(x0 + 0.08, y + sec_h / 2 + 0.005, sec_name.upper(), fontsize=7.9, fontweight="bold", color=SECTION_FG,
                va="center")
        y += sec_h
        for r in rows:
            label = r.ind.label + (f"  [{r.note}]" if r.note and r.note != "unavailable" else "")
            ax.text(x0 + 0.08, y + row_h / 2 + 0.004, label, fontsize=7.0, color=TEXT, va="center",
                    clip_on=True)
            tag = {"PROXY": "P", "UNAVAILABLE": "U"}.get(r.ind.classification, "")
            if tag:
                ax.text(x0 + label_w + tag_w / 2, y + row_h / 2, tag, fontsize=5.8, color="#7F7F7F", ha="center",
                        va="center", fontweight="bold")
            ax.plot([x0, x0 + label_w + tag_w], [y + row_h, y + row_h], color=LABEL_LINE, lw=0.5)
            for j, c in enumerate(r.cells):
                cx = x0 + label_w + tag_w + j * col_w
                if c.status in (NA, UNAVAILABLE) or c.value is None:
                    face, txt, fg, style = NA_BG, ("n/a" if c.status == UNAVAILABLE else "N/A"), NA_FG, "normal"
                else:
                    face = c.color or "#FFFFFF"
                    txt = fmt_value(c.value, r.ind.fmt)
                    fg, style = TEXT, "normal"
                    if c.status == STALE:
                        txt += "†"
                        fg, style = "#444444", "italic"
                ax.add_patch(Rectangle((cx, y), col_w, row_h, facecolor=face, edgecolor=GRID_LINE, lw=0.8))
                if c.carried and c.status not in (NA, UNAVAILABLE):
                    t = 0.07  # small corner triangle: value carried from an earlier observation date
                    ax.add_patch(Polygon([(cx + 0.012, y + 0.012), (cx + t, y + 0.012), (cx + 0.012, y + t)],
                                         closed=True, facecolor=CARRIED, edgecolor="none"))
                ax.text(cx + col_w / 2, y + row_h / 2 + 0.004, txt, fontsize=6.5 if len(txt) <= 7 else 5.9, color=fg,
                        ha="center", va="center", style=style)
            y += row_h
    # outer frame line under the table
    ax.plot([x0, x0 + total_w], [y, y], color=HEADER_BG, lw=1.0)

    # ---- footnotes ---------------------------------------------------------------
    y += 0.20
    for line in wrapped:
        ax.text(x0, y, line, fontsize=6.4, color=MUTED, va="top")
        y += foot_line_h

    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=dpi, facecolor="white")
    plt.close(fig)
    return path


def default_footnotes(grid: Grid, unavailable_labels: list[str], color_mode: str, generated_at: datetime,
                      fixture_mode: bool = False) -> list[str]:
    notes = [
        "† = stale: the newest available observation is older than the row's freshness threshold "
        "(hover a cell in market_heatmap.html for its true observation date). N/A = no observation available for that date "
        "(never filled with zero). Corner mark = daily series not yet published for that date, so the prior "
        "observation is shown. P = proxy metric (economically similar, not identical, to the named measure).",
        "Columns show the latest observation dated on/before each column date that had been published by then. "
        "Changes use calendar look-backs (1-wk = 7 days, 13-wk = 91 days); correlations use 13 non-overlapping "
        "weekly returns.",
    ]
    if color_mode == "directional":
        notes.append("Colors (directional): green = favorable / red = unfavorable for risk assets per each row's "
                     "configured direction; blue/orange = neutral rows (low/high, no judgment). Intensity is relative "
                     "to each row's own trailing 5-yr p10/p50/p90, the displayed window, or fixed thresholds "
                     "(see docs/methodology.md).")
    elif color_mode == "percentile":
        notes.append("Colors (percentile mode): red = low vs the row's own trailing 5-yr history, green = high. "
                     "No economic judgement implied.")
    else:
        notes.append("Colors (neutral mode): blue = below the row's 5-yr median, orange = above; intensity = distance.")
    notes.append("GPU rental rows: Ornn Compute Price Index (executed trades; free tier gives a trailing 3 months, "
                 "older history accumulates locally). LLM list prices before the first live run come from Internet "
                 "Archive captures of the same OpenRouter endpoint (N/A before a model's launch). Forward P/E and "
                 "forward EPS growth are built from Yahoo consensus for every constituent (history: consensus 7/30/60/90 "
                 "days ago, then daily); trailing earnings growth aggregates constituents' GAAP net income from SEC filings.")
    if unavailable_labels:
        notes.append("Not available from free/compliant sources (listed in the data-quality report): "
                     + "; ".join(unavailable_labels) + ".")
    notes.append("Sources: FRED (H.15, ICE BofA OAS, Fed H.10), EIA, NY Fed (SOFR, EFFR, ACM term premium), "
                 "Cleveland Fed nowcasts, Yahoo Finance via yfinance, SEC EDGAR XBRL, State Street SPY holdings, "
                 "Ornn Data (OCPI/OTPI), OpenRouter, Internet Archive, Kalshi, Polymarket. Personal research use; "
                 "not investment advice; do not redistribute.")
    stamp = f"Generated {generated_at.strftime('%Y-%m-%d %H:%M %Z')}."
    if fixture_mode:
        stamp += " FIXTURE DATA - NOT LIVE."
    notes.append(stamp)
    return notes
