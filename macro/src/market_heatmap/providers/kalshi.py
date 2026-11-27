"""Kalshi public market data (no authentication needed for market data).

Metadata: GET /trade-api/v2/markets/{ticker}
History:  GET /trade-api/v2/series/{series}/markets/{ticker}/candlesticks
          ?start_ts&end_ts&period_interval=1440   (daily candles, US/Eastern days)

Probability on day d = close of the last traded YES price that day (USD 0-1);
if nothing traded, the midpoint of the closing YES bid and ask.
"""

from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone

import pandas as pd

from ..calendar import NY
from ..database import utc_now_iso
from .base import FetchContext, FetchResult, Provider

BASE = "https://api.elections.kalshi.com/trade-api/v2"
ACTIVE = {"active", "open", "initialized", "unopened"}
PROB_METHOD = "Daily candle close of last traded YES price (USD 0-1); midpoint of closing YES bid/ask if no trade."


def _f(x):
    try:
        return None if x in (None, "") else float(x)
    except (TypeError, ValueError):
        return None


def parse_candles(payload: dict) -> pd.DataFrame:
    candles = payload.get("candlesticks")
    if candles is None:
        raise ValueError(f"Kalshi candlesticks response missing 'candlesticks' (keys {list(payload)[:5]})")
    rows = []
    for c in candles:
        end_ts = c.get("end_period_ts")
        if end_ts is None:
            continue
        d = (datetime.fromtimestamp(int(end_ts) - 1, tz=timezone.utc).astimezone(NY)).date()
        price = c.get("price") or {}
        p = _f(price.get("close_dollars"))
        method = "last"
        if p is None:
            bid, ask = _f((c.get("yes_bid") or {}).get("close_dollars")), _f((c.get("yes_ask") or {}).get("close_dollars"))
            if bid is not None and ask is not None:
                p, method = (bid + ask) / 2, "mid"
        if p is not None:
            rows.append((d, p, {"method": method, "volume": _f(c.get("volume_fp"))}))
    return pd.DataFrame(rows, columns=["obs_date", "value", "meta"]).drop_duplicates("obs_date", keep="last")


def market_record(market: dict, key: str, outcome: str) -> dict:
    rules = " ".join(x for x in [market.get("rules_primary"), market.get("rules_secondary")] if x)
    return {
        "market_key": key, "platform": "kalshi", "market_id": market.get("ticker"),
        "question": f"{market.get('title', '')} - {market.get('yes_sub_title') or outcome}".strip(" -"),
        "outcome": market.get("yes_sub_title") or outcome, "rules": rules, "probability_method": PROB_METHOD,
        "status": market.get("status"), "close_time": market.get("close_time"), "result": market.get("result") or None,
        "url": f"https://kalshi.com/markets/{(market.get('event_ticker') or '').lower()}",
        "last_checked_at": utc_now_iso(),
        "meta": {"event_ticker": market.get("event_ticker"), "last_price": market.get("last_price_dollars"),
                 "yes_bid": market.get("yes_bid_dollars"), "yes_ask": market.get("yes_ask_dollars")},
    }


class KalshiProvider(Provider):
    name = "kalshi"

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        out = []
        for m in self.cfg.markets:
            if m.platform != "kalshi":
                continue
            key = m.series_key
            try:
                market = self.http.get_json(f"{BASE}/markets/{m.market_id}", expect=dict).get("market")
                if not market:
                    raise ValueError("market not found")
                rec = market_record(market, m.key, m.outcome)
                self.db.upsert_market(rec)
                status = (market.get("status") or "").lower()
                if status not in ACTIVE:
                    out.append(FetchResult(key, pd.DataFrame(columns=["obs_date", "value"]),
                                           source_detail=f"market {status}; no new prices requested",
                                           extra={"market_status": status, "result": market.get("result")}))
                    continue
                start = ctx.starts.get(key, ctx.start)
                open_time = market.get("open_time")
                if open_time:
                    start = max(start, datetime.fromisoformat(open_time.replace("Z", "+00:00")).astimezone(NY).date())
                frames = []
                chunk_start = start
                while chunk_start <= ctx.today:  # chunk to stay well within API limits
                    chunk_end = min(chunk_start + timedelta(days=360), ctx.today + timedelta(days=1))
                    params = {"start_ts": int(datetime(chunk_start.year, chunk_start.month, chunk_start.day, tzinfo=NY).timestamp()),
                              "end_ts": min(int(time.time()), int(datetime(chunk_end.year, chunk_end.month, chunk_end.day, tzinfo=NY).timestamp())),
                              "period_interval": 1440}
                    payload = self.http.get_json(f"{BASE}/series/{m.series_ticker}/markets/{m.market_id}/candlesticks",
                                                 params=params, expect=dict)
                    frames.append(parse_candles(payload))
                    chunk_start = chunk_end
                df = pd.concat(frames, ignore_index=True) if frames else pd.DataFrame(columns=["obs_date", "value", "meta"])
                df = df.drop_duplicates("obs_date", keep="last")
                # today's value from the live quote if the candle for today is not yet present
                last = _f(market.get("last_price_dollars"))
                if last is not None and (df.empty or ctx.today not in set(df["obs_date"])):
                    df = pd.concat([df, pd.DataFrame([(ctx.today, last, {"method": "last (live quote)"})],
                                                     columns=["obs_date", "value", "meta"])], ignore_index=True)
                df = df[df["obs_date"] <= ctx.today].sort_values("obs_date").reset_index(drop=True)
                out.append(FetchResult(key, df, source_detail="Kalshi candlesticks API", extra={"market_status": status}))
            except Exception as exc:
                out.append(FetchResult(key, error=f"{type(exc).__name__}: {exc}"))
        return out
