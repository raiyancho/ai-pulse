"""FRED (Federal Reserve Bank of St. Louis).

With FRED_API_KEY: official JSON API (api.stlouisfed.org/fred/series/observations).
Without a key:     the public CSV download used by the FRED website
                   (fred.stlouisfed.org/graph/fredgraph.csv?id=...). This host stalls
                   requests carrying unrecognised User-Agents, so the stock
                   python-requests agent is sent.
"""

from __future__ import annotations

import io

import pandas as pd

from ..logging_utils import get_logger
from .base import FetchContext, FetchResult, Provider

log = get_logger("fred")

API_URL = "https://api.stlouisfed.org/fred/series/observations"
CSV_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv"


def parse_fred_json(payload: dict) -> pd.DataFrame:
    obs = payload.get("observations")
    if obs is None:
        raise ValueError(f"FRED JSON missing 'observations' (keys: {list(payload)[:6]})")
    dates = [o["date"] for o in obs]
    vals = [None if o.get("value") in (".", "", None) else o["value"] for o in obs]
    df = pd.DataFrame({"obs_date": pd.to_datetime(dates).date, "value": pd.to_numeric(pd.Series(vals, dtype=object), errors="coerce")})
    return df.dropna(subset=["value"]).reset_index(drop=True)


def parse_fred_csv(text: str, series_id: str) -> pd.DataFrame:
    df = pd.read_csv(io.StringIO(text), na_values=["."], keep_default_na=True)
    date_col = "observation_date" if "observation_date" in df.columns else ("DATE" if "DATE" in df.columns else df.columns[0])
    if series_id not in df.columns:
        raise ValueError(f"FRED CSV missing column {series_id}; got {list(df.columns)}")
    out = pd.DataFrame({"obs_date": pd.to_datetime(df[date_col]).dt.date, "value": pd.to_numeric(df[series_id], errors="coerce")})
    return out.dropna(subset=["value"]).reset_index(drop=True)


class FredProvider(Provider):
    name = "fred"

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        key = self.env("FRED_API_KEY")
        results = []
        for s in self.series():
            start = ctx.starts.get(s.key, ctx.start)
            try:
                if key:
                    payload = self.http.get_json(API_URL, params={"series_id": s.id, "api_key": key, "file_type": "json",
                                                                  "observation_start": start.isoformat()}, expect=dict)
                    df, detail = parse_fred_json(payload), "FRED API (api.stlouisfed.org)"
                else:
                    resp = self.http.get(CSV_URL, params={"id": s.id, "cosd": start.isoformat()}, use_default_ua=False)
                    df, detail = parse_fred_csv(resp.text, s.id), "FRED keyless CSV (fred.stlouisfed.org/graph/fredgraph.csv)"
                df = df[df["obs_date"] >= start]
                results.append(FetchResult(s.key, df, source_detail=detail))
            except Exception as exc:  # isolate per-series failures
                results.append(FetchResult(s.key, error=f"{type(exc).__name__}: {exc}"))
        return results
