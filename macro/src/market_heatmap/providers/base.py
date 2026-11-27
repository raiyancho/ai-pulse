"""Provider interface shared by all data sources."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from datetime import date
from typing import TYPE_CHECKING

import pandas as pd

if TYPE_CHECKING:
    from ..config import Config, SeriesDef
    from ..database import Database
    from ..http import HttpClient


@dataclass
class FetchResult:
    """Observations for one series. frame columns: obs_date (date), value (float), optional meta / published_at."""

    series_key: str
    frame: pd.DataFrame | None = None
    error: str | None = None
    source_detail: str = ""       # e.g. which endpoint variant was used (API vs keyless file)
    extra: dict = field(default_factory=dict)

    @property
    def ok(self) -> bool:
        return self.error is None and self.frame is not None


@dataclass
class FetchContext:
    start: date                # earliest obs date requested
    end: date                  # latest obs date allowed (last completed session / today)
    today: date                # US/Eastern calendar date of the run
    full: bool                 # True for backfill runs
    starts: dict[str, date] = field(default_factory=dict)  # per-series incremental start dates


class Provider:
    name: str = "base"

    def __init__(self, cfg: "Config", http: "HttpClient", db: "Database"):
        self.cfg = cfg
        self.http = http
        self.db = db

    def series(self) -> list["SeriesDef"]:
        return self.cfg.series_for_provider(self.name)

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:  # pragma: no cover - interface
        raise NotImplementedError

    # helpers -----------------------------------------------------------------
    @staticmethod
    def env(name: str) -> str | None:
        v = os.environ.get(name, "").strip()
        return v or None

    @staticmethod
    def frame(dates, values, meta=None) -> pd.DataFrame:
        df = pd.DataFrame({"obs_date": pd.to_datetime(list(dates)).date, "value": pd.to_numeric(pd.Series(list(values)), errors="coerce").values})
        if meta is not None:
            df["meta"] = list(meta)
        df = df.dropna(subset=["value"]).drop_duplicates("obs_date", keep="last").sort_values("obs_date")
        return df.reset_index(drop=True)
