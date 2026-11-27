"""S&P 500 trailing 12-month earnings growth from SEC XBRL filings (official, free).

Source: SEC "frames" API - one request returns every filer's value of a concept for a
calendar period: https://data.sec.gov/api/xbrl/frames/us-gaap/NetIncomeLoss/USD/CY2026Q2.json
Constituent CIKs come from Wikipedia's S&P 500 constituents table (CIK column).

Method (PROXY for index trailing EPS growth):
  * quarterly net income attributable to the parent (us-gaap:NetIncomeLoss), falling back to
    us-gaap:ProfitLoss (includes minority interests) for filers that do not use the first tag;
    calendarized by the SEC; Q4 = annual (CY frame) minus Q1-Q3 when not filed separately
  * for each calendar quarter Q, the matched sample = current constituents with all 8
    quarters Q-7..Q; growth = sum(TTM to Q) / sum(TTM to Q-4) - 1, in percent
  * a quarter is published only when >= min_coverage of constituents are in the sample
  * observation date = quarter end; publication lag 50 days (10-Q / 10-K filing window)
Caveats: GAAP (not operating) earnings, aggregate dollars (no per-share divisor),
today's constituents and today's (restated) filings -> history is not point-in-time.
"""

from __future__ import annotations

import io
import os
from datetime import date

import pandas as pd

from .base import FetchContext, FetchResult, Provider

FRAMES = "https://data.sec.gov/api/xbrl/frames/us-gaap/{tag}/USD/{period}.json"
TAGS = ("NetIncomeLoss", "ProfitLoss")  # first tag wins when a filer reports both
WIKI_URL = "https://en.wikipedia.org/wiki/List_of_S%26P_500_companies"
QUARTER_END = {1: (3, 31), 2: (6, 30), 3: (9, 30), 4: (12, 31)}


def parse_wiki_ciks(html: str) -> dict[str, int]:
    t = pd.read_html(io.StringIO(html), attrs={"id": "constituents"})[0]
    if "CIK" not in t.columns:
        raise ValueError("Wikipedia constituents table has no CIK column")
    return {str(s).replace(".", "-"): int(c) for s, c in zip(t["Symbol"], t["CIK"]) if pd.notna(c)}


def frame_values(payload: dict, ciks: set[int]) -> dict[int, float]:
    if "data" not in payload:
        raise ValueError(f"SEC frame missing data ({list(payload)[:5]})")
    return {int(r["cik"]): float(r["val"]) for r in payload["data"] if int(r["cik"]) in ciks}


def quarters_back(today: date, n: int) -> list[tuple[int, int]]:
    """Last n completed calendar quarters, oldest first."""
    y, q = today.year, (today.month - 1) // 3  # quarter before the current one
    if q == 0:
        y, q = y - 1, 4
    out = []
    for _ in range(n):
        out.append((y, q))
        q -= 1
        if q == 0:
            y, q = y - 1, 4
    return list(reversed(out))


def build_quarterly(quarterly: dict[tuple[int, int], dict[int, float]],
                    annual: dict[int, dict[int, float]]) -> dict[tuple[int, int], dict[int, float]]:
    """Fill missing Q4 values as annual minus Q1-Q3."""
    out = {k: dict(v) for k, v in quarterly.items()}
    for (y, q) in list(out):
        if q != 4 or y not in annual:
            continue
        for cik, fy in annual[y].items():
            if cik in out[(y, 4)]:
                continue
            parts = [out.get((y, i), {}).get(cik) for i in (1, 2, 3)]
            if all(p is not None for p in parts):
                out[(y, 4)][cik] = fy - sum(parts)
    return out


def ttm_growth(quarterly: dict[tuple[int, int], dict[int, float]], ciks: set[int],
               min_coverage: float) -> pd.DataFrame:
    """Matched-sample aggregate TTM growth for every quarter with 8 quarters of history."""
    keys = sorted(quarterly)
    rows = []
    for i in range(7, len(keys)):
        window = keys[i - 7:i + 1]
        if any((window[j][0] * 4 + window[j][1]) - (window[j - 1][0] * 4 + window[j - 1][1]) != 1 for j in range(1, 8)):
            continue
        sample = [c for c in ciks if all(c in quarterly[k] for k in window)]
        cov = len(sample) / max(1, len(ciks))
        if cov < min_coverage:
            continue
        now = sum(quarterly[k][c] for k in window[4:] for c in sample)
        prev = sum(quarterly[k][c] for k in window[:4] for c in sample)
        if prev <= 0:
            continue
        y, q = window[-1]
        m, d = QUARTER_END[q]
        rows.append((date(y, m, d), (now / prev - 1) * 100,
                     {"quarter": f"{y}Q{q}", "n_companies": len(sample), "coverage": round(cov, 4),
                      "ttm_net_income_bn": round(now / 1e9, 1)}))
    return pd.DataFrame(rows, columns=["obs_date", "value", "meta"])


class SecEarningsProvider(Provider):
    name = "computed_sec"
    KEY = "computed:SPX_TTM_EARNINGS_GROWTH"

    def _headers(self) -> dict:
        contact = os.environ.get("SEC_CONTACT_EMAIL", "").strip()
        # SEC fair-access policy asks automated clients to identify themselves
        return {"User-Agent": f"market-heatmap/0.1 personal research {contact}".strip()}

    def _period(self, period: str, ciks: set[int], ttl: float, required: bool = True) -> dict[int, float]:
        merged: dict[int, float] = {}
        for tag in reversed(TAGS):  # later tags first, so the preferred tag overwrites
            try:
                merged.update(frame_values(self.http.get_json(FRAMES.format(tag=tag, period=period),
                                                              headers=self._headers(), expect=dict, cache_ttl=ttl), ciks))
            except Exception:
                if required and tag == TAGS[0]:
                    raise
        return merged

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        try:
            ciks_by_ticker = parse_wiki_ciks(self.http.get(WIKI_URL, cache_ttl=12 * 3600).text)
            ciks = set(ciks_by_ticker.values())
            n_q = 4 * 4 + 7  # 4 years of growth values + 7 quarters of look-back
            qs = quarters_back(ctx.today, n_q)
            quarterly, annual = {}, {}
            for i, (y, q) in enumerate(qs):
                ttl = 12 * 3600 if i >= len(qs) - 3 else 7 * 86400  # older frames rarely change
                quarterly[(y, q)] = self._period(f"CY{y}Q{q}", ciks, ttl)
            for y in sorted({y for y, q in qs if q == 4}):
                annual[y] = self._period(f"CY{y}", ciks, 24 * 3600, required=False)
            full = build_quarterly(quarterly, annual)
            min_cov = self.cfg.settings.get("sec_earnings", {}).get("min_coverage", 0.75)
            df = ttm_growth(full, ciks, min_cov)
            if df.empty:
                raise RuntimeError(f"no quarter reached {min_cov:.0%} constituent coverage")
            df = df[df["obs_date"] >= ctx.starts.get(self.KEY, ctx.start)]
            return [FetchResult(self.KEY, df.reset_index(drop=True),
                                source_detail=f"SEC XBRL frames, {len(ciks)} constituent CIKs (Wikipedia)")]
        except Exception as exc:
            return [FetchResult(self.KEY, error=f"{type(exc).__name__}: {exc}")]
