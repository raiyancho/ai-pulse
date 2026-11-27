"""Excel snapshot of the dashboard (openpyxl): Daily, Weekly and Data Quality sheets.

A static snapshot: every cell holds the real number with a native Excel number
format, and the same fill colour as the dashboard. Percent rows are written as
Excel fractions (5.10 % -> 0.051 shown as 5.10%) so every spreadsheet app
displays them the same way. Stale / not-yet-published cells carry a comment with
the true observation date.
"""

from __future__ import annotations

import math
from datetime import datetime
from pathlib import Path

import pandas as pd
from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from ..grid import NA, STALE, UNAVAILABLE, Grid

NAVY = "1F3864"
SECTION = "D6DCE4"
NA_FILL = "F2F2F2"
WHITE_LINE = Side(style="thin", color="FFFFFF")

# fmt code -> (Excel number format, multiplier from stored display units)
EXCEL_FORMATS: dict[str, tuple[str, float]] = {
    "int": ("#,##0", 1.0),
    "dec1": ("#,##0.0", 1.0),
    "dec2": ("#,##0.00", 1.0),
    "pct0": ("0%", 0.01),
    "pct1": ("0.0%", 0.01),
    "pct2": ("0.00%", 0.01),
    "chg_pct1": ("+0.0%;-0.0%;0.0%", 0.01),
    "chg_pp1": ("+0.0;-0.0;0.0", 1.0),
    "bp0": ("#,##0", 1.0),
    "chg_bp0": ("+0;-0;0", 1.0),
    "usd0": ('"$"#,##0', 1.0),
    "usd2": ('"$"#,##0.00', 1.0),
    "chg_usd2": ("+0.00;-0.00;0.00", 1.0),
    "corr2": ("0.00", 1.0),
}


def _font(**kw) -> Font:
    return Font(name="Arial", size=kw.pop("size", 9), **kw)


def _write_grid(ws, grid: Grid, title: str, subtitle: str) -> None:
    cols = grid.columns
    ws.sheet_view.showGridLines = False
    ws["A1"] = title
    ws["A1"].font = _font(size=15, bold=True, color=NAVY)
    ws["A2"] = subtitle
    ws["A2"].font = _font(italic=True, color="555555")
    hdr_fill = PatternFill("solid", fgColor=NAVY)
    head = [("Indicator", 46), ("Unit", 8)]
    for j, (text, width) in enumerate(head, start=1):
        c = ws.cell(row=4, column=j, value=text)
        c.font, c.fill = _font(bold=True, color="FFFFFF"), hdr_fill
        c.alignment = Alignment(horizontal="left" if j == 1 else "center", vertical="center")
        ws.column_dimensions[get_column_letter(j)].width = width
    for j, d in enumerate(cols, start=3):
        c = ws.cell(row=4, column=j, value=datetime(d.year, d.month, d.day))
        c.number_format = "m/d"
        c.font, c.fill = _font(bold=True, color="FFFFFF"), hdr_fill
        c.alignment = Alignment(horizontal="center", vertical="center")
        ws.column_dimensions[get_column_letter(j)].width = 8.5
    ws.row_dimensions[4].height = 20
    sec_fill = PatternFill("solid", fgColor=SECTION)
    na_fill = PatternFill("solid", fgColor=NA_FILL)
    border = Border(left=WHITE_LINE, right=WHITE_LINE, top=WHITE_LINE, bottom=WHITE_LINE)
    r = 5
    for sec, rows in grid.sections():
        ws.cell(row=r, column=1, value=sec.upper()).font = _font(bold=True, color=NAVY)
        for j in range(1, len(cols) + 3):
            ws.cell(row=r, column=j).fill = sec_fill
        r += 1
        for row in rows:
            ind = row.ind
            label = ind.label + (f"  [{row.note}]" if row.note and row.note != "unavailable" else "")
            ws.cell(row=r, column=1, value=label).font = _font()
            u = ws.cell(row=r, column=2, value=ind.unit)
            u.font, u.alignment = _font(size=8, color="7F7F7F"), Alignment(horizontal="center")
            numfmt, k = EXCEL_FORMATS.get(ind.fmt, ("#,##0.00", 1.0))
            for j, (d, cell) in enumerate(zip(cols, row.cells), start=3):
                c = ws.cell(row=r, column=j)
                c.border = border
                c.alignment = Alignment(horizontal="center")
                if cell.status in (NA, UNAVAILABLE) or cell.value is None or not math.isfinite(cell.value):
                    c.value = "n/a" if cell.status == UNAVAILABLE else "N/A"
                    c.font, c.fill = _font(size=8, color="9A9A9A"), na_fill
                    continue
                c.value = cell.value * k
                c.number_format = numfmt
                if cell.color:
                    c.fill = PatternFill("solid", fgColor=cell.color.lstrip("#"))
                if cell.status == STALE:
                    c.font = _font(italic=True, color="444444")
                    c.comment = Comment(f"Stale: latest observation dated {cell.obs_date.isoformat()}", "market-heatmap")
                else:
                    c.font = _font()
                    if cell.carried:
                        c.comment = Comment(f"Not yet published for {d.isoformat()}; showing the "
                                            f"observation of {cell.obs_date.isoformat()}", "market-heatmap")
            r += 1
    ws.freeze_panes = "C5"  # indicator names and dates stay visible while scrolling
    note = ws.cell(row=r + 1, column=1, value=(
        "Italic = stale (comment has the true observation date). Comment only = not yet published for that date, "
        "prior observation shown. N/A = no observation. Values are a snapshot; colors match the dashboard."))
    note.font = _font(size=8, italic=True, color="555555")


def _write_table(ws, df: pd.DataFrame) -> None:
    hdr_fill = PatternFill("solid", fgColor=NAVY)
    status_fill = {"OK": "C6EFCE", "STALE": "FFEB9C", "FAILED": "FFC7CE", "NO_DATA": "FFC7CE", "UNAVAILABLE": "D9D9D9"}
    widths = {"label": 40, "failure_reason": 60, "method": 60, "provider": 34, "notes": 50, "flags": 24}
    for j, col in enumerate(df.columns, start=1):
        c = ws.cell(row=1, column=j, value=col)
        c.font, c.fill = _font(bold=True, color="FFFFFF"), hdr_fill
        ws.column_dimensions[get_column_letter(j)].width = widths.get(col, 14)
    for i, rec in enumerate(df.itertuples(index=False), start=2):
        for j, v in enumerate(rec, start=1):
            if v is None or (isinstance(v, float) and math.isnan(v)):
                continue
            c = ws.cell(row=i, column=j, value=v if isinstance(v, (int, float, str)) else str(v))
            c.font = _font(size=8)
            if df.columns[j - 1] == "status" and v in status_fill:
                c.fill = PatternFill("solid", fgColor=status_fill[v])
    ws.freeze_panes = "D2"
    ws.auto_filter.ref = ws.dimensions


def write_excel_snapshot(path: Path, daily: Grid, weekly: Grid, quality: pd.DataFrame, *, generated_at: datetime,
                         latest_on: str = "right", title_suffix: str = "") -> Path:
    wb = Workbook()
    ws = wb.active
    ws.title = "Daily"
    asof = max(daily.columns) if daily.columns else None
    _write_grid(ws, daily, f"Market Heat Map - Daily{title_suffix}",
                f"{len(daily.columns)} U.S. trading sessions, latest on the {latest_on}; as of the "
                f"{asof.isoformat() if asof else 'n/a'} close; generated {generated_at:%Y-%m-%d %H:%M %Z}")
    wk = max(weekly.columns) if weekly.columns else None
    _write_grid(wb.create_sheet("Weekly"), weekly, f"Market Heat Map - Weekly{title_suffix}",
                f"{len(weekly.columns)} completed U.S. trading weeks (last session of each week), latest on the "
                f"{latest_on}; week ending {wk.isoformat() if wk else 'n/a'}")
    _write_table(wb.create_sheet("Data Quality"), quality)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.xlsx")
    wb.save(tmp)
    tmp.replace(path)  # atomic: an open/downloading copy never sees a half-written file
    return path
