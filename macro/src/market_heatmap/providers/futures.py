"""NYMEX WTI (CL) M1-M2 calendar spread from individual contract quotes on Yahoo.

EIA stopped publishing NYMEX futures prices (RCLC1-4) in April 2024, so this is
built from Yahoo's per-contract tickers (e.g. CLX26.NYM). Yahoo drops contracts
shortly after expiry, so history only exists while both contracts are listed;
the series is persisted and accumulates going forward.

CME rule (CL): trading terminates 3 business days before the 25th calendar day
of the month preceding the delivery month; if the 25th is not a business day,
4 business days before the 25th. Business days approximated with the NYSE
calendar (CME energy holidays coincide with NYSE holidays except rare cases).
"""

from __future__ import annotations

from datetime import date, timedelta

import pandas as pd

from ..calendar import is_session
from .base import FetchContext, FetchResult, Provider
from .yahoo_client import download_prices

MONTH_CODES = "FGHJKMNQUVXZ"


def cl_last_trade_date(year: int, month: int) -> date:
    """Last trading day of the CL contract for delivery month (year, month)."""
    py, pm = (year, month - 1) if month > 1 else (year - 1, 12)
    d25 = date(py, pm, 25)
    back = 3 if is_session(d25) else 4
    d = d25
    count = 0
    while count < back:
        d -= timedelta(days=1)
        if is_session(d):
            count += 1
    return d


def contract_ticker(year: int, month: int) -> str:
    return f"CL{MONTH_CODES[month - 1]}{year % 100:02d}.NYM"


def front_contracts(d: date, n: int = 2) -> list[tuple[int, int]]:
    """The first n CL delivery months whose last trade date is on/after d."""
    out = []
    y, m = d.year, d.month
    while len(out) < n:
        if cl_last_trade_date(y, m) >= d:
            out.append((y, m))
        m += 1
        if m > 12:
            y, m = y + 1, 1
    return out


def compute_m1_m2(dates: list[date], closes: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for d in dates:
        (y1, m1), (y2, m2) = front_contracts(d, 2)
        t1, t2 = contract_ticker(y1, m1), contract_ticker(y2, m2)
        ts = pd.Timestamp(d)
        if t1 in closes.columns and t2 in closes.columns and ts in closes.index:
            p1, p2 = closes.at[ts, t1], closes.at[ts, t2]
            if pd.notna(p1) and pd.notna(p2):
                rows.append((d, float(p1) - float(p2), {"m1": t1, "m2": t2, "m1_close": float(p1), "m2_close": float(p2)}))
    return pd.DataFrame(rows, columns=["obs_date", "value", "meta"])


class WtiSpreadProvider(Provider):
    name = "computed_futures"
    KEY = "computed:WTI_M1_M2"

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        start = ctx.starts.get(self.KEY, ctx.start)
        start = max(start, ctx.today - timedelta(days=200))  # Yahoo keeps no expired contracts anyway
        dates = [start + timedelta(days=i) for i in range((ctx.end - start).days + 1)]
        dates = [d for d in dates if is_session(d)]
        # Yahoo delists contracts right after expiry; don't request ones that expired before this week
        needed = sorted({contract_ticker(*c) for d in dates for c in front_contracts(d, 2)
                         if cl_last_trade_date(*c) >= ctx.today - timedelta(days=5)})
        try:
            fields, errors = download_prices(needed, start - timedelta(days=5), cache_dir=self.cfg.path("cache_dir"),
                                             max_retries=1, retry_missing=False)
        except Exception as exc:
            return [FetchResult(self.KEY, error=f"{type(exc).__name__}: {exc}")]
        closes = fields.get("Close", pd.DataFrame())
        if closes.empty:
            return [FetchResult(self.KEY, error="no CL contract prices returned by Yahoo")]
        df = compute_m1_m2(dates, closes)
        if df.empty:
            return [FetchResult(self.KEY, error="front/second CL contracts not both available on Yahoo")]
        return [FetchResult(self.KEY, df, source_detail="Yahoo Finance NYMEX CL contract quotes",
                            extra={"unavailable_contracts": sorted(errors)})]
