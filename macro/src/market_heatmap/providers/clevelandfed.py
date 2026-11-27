"""Federal Reserve Bank of Cleveland inflation nowcasts.

Source: the JSON data file behind the nowcasting chart
(…/webcharts/inflationnowcasting/nowcast_year.json). It is a list of chart
objects, one per *target month* (chart.subcaption, e.g. "2026-10"), each holding
the nowcast published on every business day (categories, labelled MM/DD) for that
target month. Category entries flagged `vline` are release markers, not data.

We build a real-time daily series: value on date d = the nowcast for the target
month equal to d's calendar month, as published on d.
"""

from __future__ import annotations

from datetime import date

import pandas as pd

from .base import FetchContext, FetchResult, Provider

URL = "https://www.clevelandfed.org/-/media/files/webcharts/inflationnowcasting/nowcast_year.json"


def _label_to_date(label: str, target_year: int, target_month: int) -> date | None:
    try:
        mm, dd = (int(x) for x in label.split("/"))
    except ValueError:
        return None
    best = None
    for y in (target_year - 1, target_year, target_year + 1):
        try:
            cand = date(y, mm, dd)
        except ValueError:
            continue
        dist = abs((cand - date(target_year, target_month, 15)).days)
        if best is None or dist < best[0]:
            best = (dist, cand)
    return best[1] if best else None


def parse_nowcast_charts(charts: list, seriesname: str) -> pd.DataFrame:
    if not isinstance(charts, list):
        raise ValueError("Cleveland Fed nowcast file: expected a list of charts")
    rows = []
    for ch in charts:
        sub = str(ch.get("chart", {}).get("subcaption", ""))
        try:
            ty, tm = (int(x) for x in sub.split("-")[:2])
        except ValueError:
            continue
        cats = [c for c in ch.get("categories", [{}])[0].get("category", []) if not c.get("vline")]
        ds = next((d for d in ch.get("dataset", []) if d.get("seriesname") == seriesname), None)
        if ds is None:
            continue
        data = ds.get("data", [])
        if len(data) != len(cats):
            raise ValueError(f"Cleveland Fed chart {sub}: {len(data)} values vs {len(cats)} dates")
        for c, d in zip(cats, data):
            v = d.get("value")
            if v in (None, ""):
                continue
            dt = _label_to_date(c.get("label", ""), ty, tm)
            if dt is None or (dt.year, dt.month) != (ty, tm):
                continue  # keep only nowcasts of the current calendar month
            rows.append((dt, float(v), f"{ty}-{tm:02d}"))
    df = pd.DataFrame(rows, columns=["obs_date", "value", "target"])
    if df.empty:
        return pd.DataFrame(columns=["obs_date", "value"])
    df = df.sort_values(["obs_date", "target"]).drop_duplicates("obs_date", keep="last")
    df["meta"] = [{"target_month": t} for t in df.pop("target")]
    return df.reset_index(drop=True)


class ClevelandFedProvider(Provider):
    name = "clevfed"

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        try:
            charts = self.http.get_json(URL, params={"sc_lang": "en"}, expect=list, cache_ttl=3 * 3600)
        except Exception as exc:
            return [FetchResult(s.key, error=f"{type(exc).__name__}: {exc}") for s in self.series()]
        out = []
        for s in self.series():
            try:
                df = parse_nowcast_charts(charts, s.id)
                df = df[df["obs_date"] >= ctx.starts.get(s.key, ctx.start)]
                out.append(FetchResult(s.key, df, source_detail="Cleveland Fed nowcast_year.json"))
            except Exception as exc:
                out.append(FetchResult(s.key, error=f"{type(exc).__name__}: {exc}"))
        return out
