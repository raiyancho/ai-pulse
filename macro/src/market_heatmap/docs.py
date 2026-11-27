"""Generates docs/data_dictionary.md from the indicator registry (single source of truth)."""

from __future__ import annotations

from pathlib import Path

from .config import Config

FREQ_TEXT = {"daily": "Daily (business days)", "weekly": "Weekly", "monthly": "Monthly",
             "snapshot": "Snapshot per run (current advertised price; no history before first collection)"}

HISTORY_TEXT = {
    "fred": "Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).",
    "eia": "Yes - decades of history in EIA files/API. Stored from backfill start (6 yrs).",
    "yahoo": "Yes - stored from backfill start (^GSPC from 2000 for the all-time high).",
    "nyfed": "Yes - SOFR since 2018, EFFR since 2016.",
    "nyfed_acm": "Yes - daily since 1961 (only the latest model vintage is published).",
    "clevfed": "Yes - real-time daily nowcasts since 2013.",
    "computed": "Computed by this project; see method.",
    "vast": "No - current offers only; history accumulates from first run.",
    "openrouter": "No - current list prices only; history accumulates from first run.",
    "kalshi": "Yes - daily candlesticks since market open.",
    "polymarket": "Yes - CLOB price history since market creation.",
}


def _series_keys(cfg: Config, ind) -> list[str]:
    keys = []
    for k in ind.inputs.values():
        if k.startswith("basket:"):
            keys += [f"yahoo:{t}:adjclose" for t in cfg.baskets[k.split(':', 1)[1]]["members"]]
        else:
            keys.append(k)
    return keys


def generate_data_dictionary(cfg: Config) -> str:
    lines = [
        "# Data dictionary",
        "",
        "_Generated from `config/indicators.yaml` and `config/markets.yaml` by `market-heatmap docs`. "
        "Do not edit by hand._",
        "",
        "Classification: **EXACT_OR_CLOSE** = directly reproducible from the named source; **PROXY** = economically "
        "similar but not identical; **UNAVAILABLE** = no reliable free/compliant source (row shown as N/A, never filled).",
        "",
        "Units: values are stored in display units - `%` and `pp` are percent numbers (e.g. -5.3 = -5.3 %), `bp` are "
        "basis points (FRED percent x 100), probabilities are 0-100.",
        "",
    ]
    counts = {}
    for ind in cfg.indicators:
        counts[ind.classification] = counts.get(ind.classification, 0) + 1
    lines.append("| Classification | Count |")
    lines.append("|---|---|")
    for k in ("EXACT_OR_CLOSE", "PROXY", "UNAVAILABLE"):
        lines.append(f"| {k} | {counts.get(k, 0)} |")
    lines.append("")
    for section in cfg.sections:
        inds = [i for i in cfg.indicators if i.section == section]
        if not inds:
            continue
        lines += [f"## {section}", ""]
        for ind in inds:
            keys = _series_keys(cfg, ind)
            sdefs = [cfg.series[k] for k in keys if k in cfg.series]
            providers = sorted({s.provider for s in sdefs})
            pinfo = [cfg.providers.get(p, {}) for p in providers]
            lines.append(f"### {ind.label}  (`{ind.id}`)")
            lines.append("")
            lines.append(f"- **Classification:** {ind.classification}")
            if ind.is_unavailable:
                lines.append(f"- **Why unavailable:** {ind.unavailable_reason}")
                lines.append(f"- **What it would need:** {ind.method}")
                lines.append("")
                continue
            lines.append(f"- **Upstream provider:** " + "; ".join(p.get("name", n) for p, n in zip(pinfo, providers)))
            ids = sorted({s.id for s in sdefs})
            lines.append(f"- **Source series:** " + ", ".join(f"`{i}`" for i in ids[:12]) + (" ..." if len(ids) > 12 else ""))
            lines.append(f"- **Endpoint:** " + " | ".join(p.get("endpoint", "") for p in pinfo))
            lines.append(f"- **Credentials:** " + "; ".join(sorted({p.get('credentials', 'none') for p in pinfo})))
            freqs = sorted({s.frequency for s in sdefs})
            lines.append(f"- **Update frequency:** " + ", ".join(FREQ_TEXT.get(f, f) for f in freqs))
            lags = sorted({s.release_lag_days for s in sdefs})
            if any(lags):
                lines.append(f"- **Publication lag used:** {max(lags)} day(s) after the observation date")
            lines.append(f"- **History available:** " + " ".join(sorted({HISTORY_TEXT.get(p, '') for p in providers})))
            units = sorted({s.unit for s in sdefs})
            lines.append(f"- **Source units:** {', '.join(units)} -> **displayed as:** {ind.unit}")
            lines.append(f"- **Calculation:** {ind.method} (transform `{ind.transform}`"
                         + (f", params {ind.params}" if ind.params else "") + ")")
            lines.append(f"- **Usage / redistribution:** " + " ".join(sorted({p.get('terms', '') for p in pinfo})))
            match = ind.timmer_match or ("Computed directly from the named source with the standard definition of the "
                                         "measure (not verified cell-by-cell against Fidelity's table)."
                                         if ind.classification == "EXACT_OR_CLOSE" else "Approximation; see calculation.")
            lines.append(f"- **Match to Timmer's metric:** {match}")
            c = ind.color
            lines.append(f"- **Coloring:** direction `{c.get('direction', 'neutral')}`, scale `{c.get('scale', 'history')}`"
                         + (f", thresholds {c.get('thresholds')}" if c.get("thresholds") else ""))
            notes = sorted({s.notes for s in sdefs if s.notes})
            if notes:
                lines.append(f"- **Notes:** " + " ".join(notes))
            lines.append("")
    return "\n".join(lines) + "\n"


def write_data_dictionary(cfg: Config) -> Path:
    path = cfg.root / "docs" / "data_dictionary.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(generate_data_dictionary(cfg))
    return path
