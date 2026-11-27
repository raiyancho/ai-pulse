"""U.S. Energy Information Administration.

With EIA_API_KEY: API v2 backward-compatible series endpoint
                  https://api.eia.gov/v2/seriesid/<v1 id>?api_key=...&start=...
Without a key:    the official EIA history spreadsheets
                  https://www.eia.gov/dnav/<pet|ng>/hist_xls/<code>.xls
                  (sheet 'Data 1': two header rows, then Date | value).
"""

from __future__ import annotations

import io

import pandas as pd

from ..logging_utils import get_logger
from .base import FetchContext, FetchResult, Provider

log = get_logger("eia")

API_URL = "https://api.eia.gov/v2/seriesid/{sid}"
XLS_URL = "https://www.eia.gov/dnav/{path}"


def parse_eia_v2(payload: dict) -> pd.DataFrame:
    resp = payload.get("response")
    if not isinstance(resp, dict) or "data" not in resp:
        err = payload.get("error") or payload.get("message") or list(payload)[:5]
        raise ValueError(f"EIA v2 response missing response.data ({err})")
    rows = resp["data"]
    if not rows:
        return pd.DataFrame(columns=["obs_date", "value"])
    df = pd.DataFrame(rows)
    out = pd.DataFrame({"obs_date": pd.to_datetime(df["period"]).dt.date, "value": pd.to_numeric(df["value"], errors="coerce")})
    return out.dropna(subset=["value"]).sort_values("obs_date").reset_index(drop=True)


def parse_eia_xls(content: bytes) -> pd.DataFrame:
    xl = pd.ExcelFile(io.BytesIO(content))
    sheet = "Data 1" if "Data 1" in xl.sheet_names else xl.sheet_names[-1]
    raw = pd.read_excel(xl, sheet_name=sheet, header=None)
    # find the header row whose first cell is 'Date'
    hdr = next((i for i in range(min(10, len(raw))) if str(raw.iat[i, 0]).strip().lower() == "date"), None)
    if hdr is None:
        raise ValueError("EIA xls: could not find 'Date' header row")
    body = raw.iloc[hdr + 1:, :2].copy()
    body.columns = ["date", "value"]
    out = pd.DataFrame({"obs_date": pd.to_datetime(body["date"], errors="coerce").dt.date,
                        "value": pd.to_numeric(body["value"], errors="coerce")})
    return out.dropna().sort_values("obs_date").reset_index(drop=True)


class EiaProvider(Provider):
    name = "eia"

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        key = self.env("EIA_API_KEY")
        results = []
        for s in self.series():
            start = ctx.starts.get(s.key, ctx.start)
            try:
                if key:
                    payload = self.http.get_json(API_URL.format(sid=s.id), params={"api_key": key, "start": start.isoformat(),
                                                                                   "length": 5000}, expect=dict)
                    df, detail = parse_eia_v2(payload), "EIA API v2 (/v2/seriesid)"
                else:
                    content = self.http.get_bytes(XLS_URL.format(path=s.extra["xls"]), min_bytes=1000, cache_ttl=3 * 3600)
                    df, detail = parse_eia_xls(content), f"EIA history spreadsheet ({s.extra['xls']})"
                df = df[df["obs_date"] >= start]
                results.append(FetchResult(s.key, df, source_detail=detail))
            except Exception as exc:
                results.append(FetchResult(s.key, error=f"{type(exc).__name__}: {exc}"))
        return results
