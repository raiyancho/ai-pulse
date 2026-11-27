"""Yahoo Finance index / ETF / stock prices (via yfinance).

Every run re-downloads the full configured history because Yahoo re-bases
adjusted closes after each dividend/split; storing only increments would mix
adjustment bases. Rows are therefore stored with revision_policy=overwrite.
Bars dated after the last *completed* NYSE session are dropped so an intraday
partial bar is never stored as a close.
"""

from __future__ import annotations

from datetime import date

import pandas as pd

from .base import FetchContext, FetchResult, Provider
from .yahoo_client import download_prices

FIELD_MAP = {"close": "Close", "high": "High", "low": "Low", "adjclose": "Adj Close"}


class YahooProvider(Provider):
    name = "yahoo"

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        series = self.series()
        long_start = date.fromisoformat(str(self.cfg.yahoo.get("history_start", "2000-01-01")))
        ohlc = set(self.cfg.yahoo.get("ohlc") or {})
        groups = {long_start: sorted({s.id.split(":")[0] for s in series if s.id.split(":")[0] in ohlc}),
                  ctx.start: sorted({s.id.split(":")[0] for s in series if s.id.split(":")[0] not in ohlc})}
        data: dict[str, dict[str, pd.DataFrame]] = {}
        errors: dict[str, str] = {}
        for start, tickers in groups.items():
            if not tickers:
                continue
            fields, errs = download_prices(tickers, start, cache_dir=self.cfg.path("cache_dir"))
            errors.update(errs)
            for t in tickers:
                data[t] = {f: fields[f][t] for f in fields if not fields[f].empty and t in fields[f].columns}
        results = []
        for s in series:
            ticker, fld = s.id.split(":")
            col = data.get(ticker, {}).get(FIELD_MAP[fld])
            if col is None or col.dropna().empty:
                results.append(FetchResult(s.key, error=errors.get(ticker, f"field {fld} missing from Yahoo response")))
                continue
            col = col.dropna()
            col = col[col.index.date <= ctx.end]
            results.append(FetchResult(s.key, self.frame(col.index, col.values), source_detail="Yahoo Finance (yfinance)"))
        return results
