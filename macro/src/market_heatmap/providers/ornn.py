"""Ornn Data public indices (no account; free "Index" tier, trailing 3 months daily).

* OCPI - Ornn Compute Price Index: daily settled GPU rental price (USD per GPU-hour)
  built from executed trades, settled 4:00 pm ET.
    GET https://data.ornn.com/api/public-index/gpu/<GPU NAME>/index-history
* OTPI - Ornn Token Price Index: daily effective LLM token price per lab (USD per
  million tokens).
    GET https://data.ornn.com/api/public-index/otpi?lab=<lab>&startDate=&endDate=

These are the endpoints Ornn's own public pages use; robots.txt allows them. The free
tier is for viewing/internal use; redistribution requires an Ornn license, so keep
outputs private. History beyond the trailing 3 months accumulates in our store.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from urllib.parse import quote

import pandas as pd

from ..calendar import NY
from .base import FetchContext, FetchResult, Provider

BASE = "https://data.ornn.com/api/public-index"


def parse_gpu_history(payload: dict) -> pd.DataFrame:
    if not payload.get("success") or not isinstance(payload.get("data"), list):
        raise ValueError(f"Ornn GPU index response not successful ({payload.get('error') or payload.get('message')})")
    rows = []
    for p in payload["data"]:
        ts, v = p.get("timestamp") or p.get("date"), p.get("index_value")
        if ts is None or v is None:
            continue
        d = datetime.fromisoformat(str(ts).replace("Z", "+00:00")).astimezone(NY).date()
        rows.append((d, float(v)))
    return pd.DataFrame(rows, columns=["obs_date", "value"]).drop_duplicates("obs_date", keep="last")


def parse_otpi(payload: dict, lab: str) -> pd.DataFrame:
    if not payload.get("success") or not isinstance(payload.get("data"), list):
        raise ValueError(f"Ornn OTPI response not successful ({payload.get('error') or payload.get('message')})")
    rows = [(pd.Timestamp(p["date"]).date(), float(p["indexPerMtok"]))
            for p in payload["data"] if p.get("lab") == lab and p.get("indexPerMtok") is not None]
    return pd.DataFrame(rows, columns=["obs_date", "value"]).drop_duplicates("obs_date", keep="last")


class OrnnProvider(Provider):
    name = "ornn"

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        out = []
        for s in self.series():
            kind, ident = s.id.split(":", 1)
            try:
                if kind == "gpu":
                    payload = self.http.get_json(f"{BASE}/gpu/{quote(ident)}/index-history", expect=dict)
                    df = parse_gpu_history(payload)
                    detail = f"Ornn OCPI {ident} ({payload.get('access', 'public')})"
                else:
                    start = max(ctx.starts.get(s.key, ctx.start), ctx.today - timedelta(days=100))
                    payload = self.http.get_json(f"{BASE}/otpi", params={
                        "lab": ident, "startDate": start.isoformat(), "endDate": ctx.today.isoformat()}, expect=dict)
                    df = parse_otpi(payload, ident)
                    detail = f"Ornn OTPI {ident} ({payload.get('access', 'public')})"
                df = df[df["obs_date"] >= ctx.starts.get(s.key, ctx.start)]
                out.append(FetchResult(s.key, df.reset_index(drop=True), source_detail=detail))
            except Exception as exc:
                out.append(FetchResult(s.key, error=f"{type(exc).__name__}: {exc}"))
        return out
