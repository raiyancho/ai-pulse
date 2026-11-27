"""Configuration loading: settings.yaml, indicators.yaml and markets.yaml.

The registry is expanded here so the rest of the code sees one flat list of
series definitions and one ordered list of indicator definitions.
"""

from __future__ import annotations

import copy
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

DEFAULT_LAG = {"daily": 0, "weekly": 0, "monthly": 0, "snapshot": 0}


def find_project_root(start: Path | None = None) -> Path:
    """Locate the project root (the directory containing config/settings.yaml)."""
    env = os.environ.get("MH_ROOT")
    if env:
        return Path(env).resolve()
    here = (start or Path.cwd()).resolve()
    for candidate in [here, *here.parents]:
        if (candidate / "config" / "settings.yaml").exists():
            return candidate
    pkg_root = Path(__file__).resolve().parents[2]
    if (pkg_root / "config" / "settings.yaml").exists():
        return pkg_root
    raise FileNotFoundError("Could not find config/settings.yaml; set MH_ROOT or run from the project directory.")


@dataclass
class SeriesDef:
    key: str
    provider: str
    id: str
    name: str
    unit: str
    frequency: str
    release_lag_days: int = 0
    revision_policy: str = "track"  # track | overwrite | settle
    bounds: tuple[float, float] | None = None
    notes: str = ""
    extra: dict[str, Any] = field(default_factory=dict)


@dataclass
class IndicatorDef:
    id: str
    section: str
    label: str
    transform: str
    unit: str
    fmt: str
    classification: str
    inputs: dict[str, str] = field(default_factory=dict)
    params: dict[str, Any] = field(default_factory=dict)
    color: dict[str, Any] = field(default_factory=dict)
    method: str = ""
    timmer_match: str = ""
    unavailable_reason: str = ""
    frequency: str = "daily"
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def is_unavailable(self) -> bool:
        return self.transform == "unavailable" or self.classification == "UNAVAILABLE"


@dataclass
class MarketDef:
    key: str
    platform: str
    market_id: str
    label: str
    series_ticker: str | None = None
    outcome: str = "Yes"
    direction: str = "neutral"
    enabled: bool = True
    why: str = ""          # why the contract matters (AI Pulse's Documentation tab)

    @property
    def series_key(self) -> str:
        return f"{self.platform}:{self.market_id}"


@dataclass
class Config:
    root: Path
    settings: dict[str, Any]
    providers: dict[str, dict[str, Any]]
    sections: list[str]
    series: dict[str, SeriesDef]
    indicators: list[IndicatorDef]
    baskets: dict[str, dict[str, Any]]
    markets: list[MarketDef]
    yahoo: dict[str, Any]

    # ---- paths -------------------------------------------------------------
    def path(self, name: str) -> Path:
        env_map = {"data_dir": "MH_DATA_DIR", "output_dir": "MH_OUTPUT_DIR"}
        if name in env_map and os.environ.get(env_map[name]):
            p = Path(os.environ[env_map[name]])
        else:
            p = Path(self.settings["paths"][name])
        return p if p.is_absolute() else (self.root / p)

    @property
    def db_path(self) -> Path:
        return self.path("database")

    @property
    def tz(self) -> str:
        return self.settings.get("timezone", "America/New_York")

    def indicator(self, indicator_id: str) -> IndicatorDef:
        for ind in self.indicators:
            if ind.id == indicator_id:
                return ind
        raise KeyError(indicator_id)

    def series_for_provider(self, provider: str) -> list[SeriesDef]:
        return [s for s in self.series.values() if s.provider == provider]


def _series_from_dict(d: dict[str, Any]) -> SeriesDef:
    known = {"key", "provider", "id", "name", "unit", "frequency", "release_lag_days", "revision_policy", "bounds", "notes"}
    freq = d.get("frequency", "daily")
    return SeriesDef(
        key=d["key"],
        provider=d["provider"],
        id=str(d.get("id", d["key"])),
        name=d.get("name", d["key"]),
        unit=d.get("unit", ""),
        frequency=freq,
        release_lag_days=int(d.get("release_lag_days", DEFAULT_LAG.get(freq, 0))),
        revision_policy=d.get("revision_policy", "track"),
        bounds=tuple(d["bounds"]) if d.get("bounds") else None,
        notes=d.get("notes", ""),
        extra={k: v for k, v in d.items() if k not in known},
    )


def _expand_yahoo(yahoo: dict[str, Any]) -> list[SeriesDef]:
    out: list[SeriesDef] = []
    for ticker, name in (yahoo.get("ohlc") or {}).items():
        for fld in ("close", "high", "low"):
            out.append(SeriesDef(key=f"yahoo:{ticker}:{fld}", provider="yahoo", id=f"{ticker}:{fld}",
                                 name=f"{name} - daily {fld} (unadjusted)", unit="index/price", frequency="daily",
                                 revision_policy="overwrite", bounds=(0.0, 1e7)))
    for ticker, name in (yahoo.get("close") or {}).items():
        out.append(SeriesDef(key=f"yahoo:{ticker}:close", provider="yahoo", id=f"{ticker}:close",
                             name=f"{name} - daily close (unadjusted)", unit="index/price", frequency="daily",
                             revision_policy="overwrite", bounds=(0.0, 1e7)))
    for ticker, name in (yahoo.get("adjclose") or {}).items():
        out.append(SeriesDef(key=f"yahoo:{ticker}:adjclose", provider="yahoo", id=f"{ticker}:adjclose",
                             name=f"{name} - dividend/split-adjusted close", unit="USD (adjusted)", frequency="daily",
                             revision_policy="overwrite", bounds=(0.0, 1e7)))
    return out


def _market_series_and_indicators(markets: list[MarketDef]) -> tuple[list[SeriesDef], list[IndicatorDef]]:
    series, inds = [], []
    for m in markets:
        series.append(SeriesDef(key=m.series_key, provider=m.platform, id=m.market_id,
                                name=f"{m.platform.title()} market {m.market_id} ({m.outcome}) probability",
                                unit="probability (0-1)", frequency="daily", revision_policy="settle",
                                bounds=(0.0, 1.0), extra={"market_key": m.key}))
        inds.append(IndicatorDef(
            id=f"pm_{m.key}", section="Politics & Prediction Markets", label=m.label,
            transform="level", unit="prob %", fmt="pct0", classification="EXACT_OR_CLOSE",
            inputs={"x": m.series_key}, params={"scale": 100.0},
            color={"direction": m.direction, "scale": "fixed", "thresholds": [10, 50, 90]},
            method=(f"{m.platform.title()} market {m.market_id}, outcome '{m.outcome}': implied probability x 100. "
                    "See config/markets.yaml for the probability definition and the Data Quality sheet for the resolution rules."),
            extra={"market_key": m.key, "why": m.why},
        ))
    return series, inds


def load_config(root: Path | None = None) -> Config:
    root = root or find_project_root()
    cfg_dir = root / "config"
    settings = yaml.safe_load((cfg_dir / "settings.yaml").read_text())
    reg = yaml.safe_load((cfg_dir / "indicators.yaml").read_text())
    mk = yaml.safe_load((cfg_dir / "markets.yaml").read_text()) if (cfg_dir / "markets.yaml").exists() else {"markets": []}

    series: dict[str, SeriesDef] = {}
    for d in reg.get("series", []):
        s = _series_from_dict(d)
        series[s.key] = s
    for s in _expand_yahoo(reg.get("yahoo", {})):
        series[s.key] = s

    markets = [MarketDef(**{k: (str(v) if k == "market_id" else v) for k, v in m.items()}) for m in (mk.get("markets") or [])]
    markets = [m for m in markets if m.enabled]
    m_series, m_inds = _market_series_and_indicators(markets)
    for s in m_series:
        series[s.key] = s

    indicators: list[IndicatorDef] = []
    known = {"id", "section", "label", "transform", "unit", "fmt", "classification", "inputs", "params", "color",
             "method", "timmer_match", "unavailable_reason", "frequency"}
    for d in reg.get("indicators", []):
        d = copy.deepcopy(d)
        indicators.append(IndicatorDef(
            id=d["id"], section=d["section"], label=d["label"], transform=d.get("transform", "level"),
            unit=d.get("unit", ""), fmt=d.get("fmt", "dec2"), classification=d.get("classification", "EXACT_OR_CLOSE"),
            inputs=d.get("inputs") or {}, params=d.get("params") or {}, color=d.get("color") or {},
            method=d.get("method", ""), timmer_match=d.get("timmer_match", ""),
            unavailable_reason=d.get("unavailable_reason", ""), frequency=d.get("frequency", ""),
            extra={k: v for k, v in d.items() if k not in known},
        ))
    indicators.extend(m_inds)

    cfg = Config(root=root, settings=settings, providers=reg.get("providers", {}), sections=reg.get("sections", []),
                 series=series, indicators=indicators, baskets=reg.get("baskets", {}), markets=markets,
                 yahoo=reg.get("yahoo", {}))
    _infer_indicator_frequency(cfg)
    validate_config(cfg)
    return cfg


def _infer_indicator_frequency(cfg: Config) -> None:
    order = {"daily": 0, "snapshot": 1, "weekly": 2, "monthly": 3}
    for ind in cfg.indicators:
        if ind.frequency:
            continue
        freqs = []
        for key in ind.inputs.values():
            if key.startswith("basket:"):
                freqs.append("daily")
            elif key in cfg.series:
                freqs.append(cfg.series[key].frequency)
        ind.frequency = max(freqs, key=lambda f: order.get(f, 0)) if freqs else "daily"


def validate_config(cfg: Config) -> None:
    """Fail fast on configuration mistakes (unknown series, duplicate ids, bad sections)."""
    seen = set()
    errors = []
    for ind in cfg.indicators:
        if ind.id in seen:
            errors.append(f"duplicate indicator id {ind.id}")
        seen.add(ind.id)
        if ind.section not in cfg.sections:
            errors.append(f"{ind.id}: unknown section {ind.section!r}")
        for key in ind.inputs.values():
            if key.startswith("basket:"):
                if key.split(":", 1)[1] not in cfg.baskets:
                    errors.append(f"{ind.id}: unknown basket {key}")
            elif key not in cfg.series:
                errors.append(f"{ind.id}: unknown input series {key}")
        if ind.classification not in ("EXACT_OR_CLOSE", "PROXY", "UNAVAILABLE"):
            errors.append(f"{ind.id}: bad classification {ind.classification}")
    for name, b in cfg.baskets.items():
        for t in b.get("members", []):
            if f"yahoo:{t}:adjclose" not in cfg.series:
                errors.append(f"basket {name}: member {t} missing from yahoo.adjclose")
    if errors:
        raise ValueError("Configuration errors:\n  " + "\n  ".join(errors))
