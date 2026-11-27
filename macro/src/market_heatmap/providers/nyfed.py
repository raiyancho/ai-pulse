"""Federal Reserve Bank of New York.

* Reference rates (SOFR incl. percentiles, EFFR): Markets Data API
  https://markets.newyorkfed.org/api/rates/<secured/sofr|unsecured/effr>/search.json?startDate=&endDate=
* ACM term premia: https://www.newyorkfed.org/medialibrary/media/research/data_indicators/ACMTermPremium.xls
  (sheet 'ACM Daily', DATE column formatted like 15-Oct-2026).
"""

from __future__ import annotations

import io
from datetime import date, timedelta

import pandas as pd

from .base import FetchContext, FetchResult, Provider

RATES_URL = "https://markets.newyorkfed.org/api/rates/{path}/search.json"
ACM_URL = "https://www.newyorkfed.org/medialibrary/media/research/data_indicators/ACMTermPremium.xls"


def parse_nyfed_rates(payload: dict, field: str) -> pd.DataFrame:
    rates = payload.get("refRates")
    if rates is None:
        raise ValueError(f"NY Fed response missing refRates (keys: {list(payload)[:5]})")
    rows = [(r["effectiveDate"], r.get(field), r.get("revisionIndicator", "")) for r in rates if r.get(field) is not None]
    df = pd.DataFrame(rows, columns=["obs_date", "value", "rev"])
    if df.empty:
        return pd.DataFrame(columns=["obs_date", "value"])
    df["obs_date"] = pd.to_datetime(df["obs_date"]).dt.date
    df["value"] = pd.to_numeric(df["value"], errors="coerce")
    df["meta"] = [{"revisionIndicator": r} if r else None for r in df.pop("rev")]
    return df.dropna(subset=["value"]).sort_values("obs_date").reset_index(drop=True)


def parse_acm_xls(content: bytes, column: str = "ACMTP10") -> pd.DataFrame:
    xl = pd.ExcelFile(io.BytesIO(content))
    sheet = "ACM Daily" if "ACM Daily" in xl.sheet_names else xl.sheet_names[-1]
    df = pd.read_excel(xl, sheet_name=sheet, usecols=lambda c: c in ("DATE", column))
    if column not in df.columns:
        raise ValueError(f"ACM workbook missing {column}")
    dates = pd.to_datetime(df["DATE"], format="%d-%b-%Y", errors="coerce")
    out = pd.DataFrame({"obs_date": dates.dt.date, "value": pd.to_numeric(df[column], errors="coerce")})
    return out.dropna().sort_values("obs_date").reset_index(drop=True)


class NyFedRatesProvider(Provider):
    name = "nyfed"

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        results = []
        cache: dict[tuple[str, date], list] = {}
        for s in self.series():
            path, field = s.id.split(":")
            start = ctx.starts.get(s.key, ctx.start)
            try:
                frames = []
                chunk_start = start
                while chunk_start <= ctx.today:  # yearly chunks keep responses small
                    chunk_end = min(chunk_start + timedelta(days=365), ctx.today)
                    ck = (path, chunk_start)
                    if ck not in cache:
                        cache[ck] = self.http.get_json(RATES_URL.format(path=path), params={
                            "startDate": chunk_start.isoformat(), "endDate": chunk_end.isoformat()}, expect=dict)
                    frames.append(parse_nyfed_rates(cache[ck], field))
                    chunk_start = chunk_end + timedelta(days=1)
                df = pd.concat(frames, ignore_index=True).drop_duplicates("obs_date", keep="last").sort_values("obs_date")
                results.append(FetchResult(s.key, df.reset_index(drop=True), source_detail="NY Fed Markets Data API"))
            except Exception as exc:
                results.append(FetchResult(s.key, error=f"{type(exc).__name__}: {exc}"))
        return results


class NyFedAcmProvider(Provider):
    name = "nyfed_acm"

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        results = []
        try:
            content = self.http.get_bytes(ACM_URL, min_bytes=100_000, cache_ttl=6 * 3600)
        except Exception as exc:
            return [FetchResult(s.key, error=f"{type(exc).__name__}: {exc}") for s in self.series()]
        for s in self.series():
            try:
                df = parse_acm_xls(content, s.id)
                df = df[df["obs_date"] >= ctx.starts.get(s.key, ctx.start)]
                results.append(FetchResult(s.key, df, source_detail="NY Fed ACMTermPremium.xls"))
            except Exception as exc:
                results.append(FetchResult(s.key, error=f"{type(exc).__name__}: {exc}"))
        return results
