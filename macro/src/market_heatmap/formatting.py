"""Number formats: one code per indicator (config `fmt`) -> display text.

Values are stored in display units (e.g. -5.3 means -5.3 %, 312 means 312 bp), so a
percent value is never multiplied by 100 at display time.
"""

from __future__ import annotations

import math

FORMATS: dict[str, str] = {
    "int": "{:,.0f}",
    "dec1": "{:,.1f}",
    "dec2": "{:,.2f}",
    "pct0": "{:.0f}%",
    "pct1": "{:.1f}%",
    "pct2": "{:.2f}%",
    "chg_pct1": "{:+.1f}%",
    "chg_pp1": "{:+.1f}",
    "bp0": "{:,.0f}",
    "chg_bp0": "{:+.0f}",
    "usd0": "${:,.0f}",
    "usd2": "${:,.2f}",
    "chg_usd2": "{:+.2f}",
    "corr2": "{:.2f}",
}


def fmt_value(v: float | None, code: str) -> str:
    if v is None or (isinstance(v, float) and not math.isfinite(v)):
        return "N/A"
    pyfmt = FORMATS.get(code, "{:,.2f}")
    s = pyfmt.format(v)
    if s.startswith("-$"):
        s = "-$" + s[2:]
    if s in ("+0", "-0"):
        s = "0"
    return s.replace("-", "−") if s.startswith("-") or "$-" in s else s


UNIT_LABELS = {
    "%": "%", "pp": "pp", "bp": "bp", "index": "index", "corr": "corr", "prob %": "prob %", "pctile": "pctile",
}
