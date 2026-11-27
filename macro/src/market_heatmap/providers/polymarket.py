"""Polymarket public data (Gamma metadata API + CLOB price history; no auth).

Metadata: GET https://gamma-api.polymarket.com/markets/{id}
History:  GET https://clob.polymarket.com/prices-history?market=<outcome token id>
          &interval=max&fidelity=1440 (daily points) and &startTs=...&fidelity=60 (recent hourly)

Probability on day d = the last price-history point timestamped on US/Eastern date d.
"""

from __future__ import annotations

import json
import time
from datetime import datetime, timezone

import pandas as pd

from ..calendar import NY
from ..database import utc_now_iso
from .base import FetchContext, FetchResult, Provider

GAMMA = "https://gamma-api.polymarket.com"
CLOB = "https://clob.polymarket.com"
PROB_METHOD = "Last CLOB price-history point of each US/Eastern day for the outcome token (USD 0-1)."


def _loads(x):
    if isinstance(x, str):
        try:
            return json.loads(x)
        except ValueError:
            return None
    return x


def outcome_token(market: dict, outcome: str) -> str:
    outcomes = _loads(market.get("outcomes")) or []
    tokens = _loads(market.get("clobTokenIds")) or []
    if outcome not in outcomes or len(tokens) != len(outcomes):
        raise ValueError(f"outcome {outcome!r} not found in {outcomes}")
    return str(tokens[outcomes.index(outcome)])


def parse_history(payload: dict) -> pd.DataFrame:
    hist = payload.get("history")
    if hist is None:
        raise ValueError(f"Polymarket prices-history missing 'history' (keys {list(payload)[:5]})")
    rows = [(datetime.fromtimestamp(int(h["t"]), tz=timezone.utc).astimezone(NY), float(h["p"])) for h in hist
            if h.get("t") is not None and h.get("p") is not None]
    if not rows:
        return pd.DataFrame(columns=["obs_date", "value"])
    df = pd.DataFrame(rows, columns=["ts", "value"]).sort_values("ts")
    df["obs_date"] = df["ts"].dt.date
    return df.groupby("obs_date", as_index=False).last()[["obs_date", "value"]]


def market_status(market: dict) -> str:
    if market.get("closed"):
        return "closed"
    if market.get("archived"):
        return "archived"
    return "active" if market.get("active") else "inactive"


def market_record(market: dict, key: str, outcome: str) -> dict:
    prices = _loads(market.get("outcomePrices")) or []
    outcomes = _loads(market.get("outcomes")) or []
    result = None
    if market.get("closed") and prices and outcomes:
        try:
            result = outcomes[[float(p) for p in prices].index(1.0)]
        except ValueError:
            result = None
    return {
        "market_key": key, "platform": "polymarket", "market_id": str(market.get("id")),
        "question": market.get("question"), "outcome": outcome, "rules": market.get("description"),
        "probability_method": PROB_METHOD, "status": market_status(market), "close_time": market.get("endDate"),
        "result": result, "url": f"https://polymarket.com/market/{market.get('slug')}", "last_checked_at": utc_now_iso(),
        "meta": {"slug": market.get("slug"), "outcomePrices": prices, "resolutionSource": market.get("resolutionSource"),
                 "umaResolutionStatuses": market.get("umaResolutionStatuses")},
    }


class PolymarketProvider(Provider):
    name = "polymarket"

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        out = []
        for m in self.cfg.markets:
            if m.platform != "polymarket":
                continue
            key = m.series_key
            try:
                market = self.http.get_json(f"{GAMMA}/markets/{m.market_id}", expect=dict)
                self.db.upsert_market(market_record(market, m.key, m.outcome))
                status = market_status(market)
                if status != "active":
                    out.append(FetchResult(key, pd.DataFrame(columns=["obs_date", "value"]),
                                           source_detail=f"market {status}; no new prices requested",
                                           extra={"market_status": status}))
                    continue
                token = outcome_token(market, m.outcome)
                frames = []
                if ctx.full or self.db.last_obs_date(key) is None:
                    frames.append(parse_history(self.http.get_json(f"{CLOB}/prices-history", params={
                        "market": token, "interval": "max", "fidelity": 1440}, expect=dict)))
                frames.append(parse_history(self.http.get_json(f"{CLOB}/prices-history", params={
                    "market": token, "startTs": int(time.time()) - 14 * 86400, "fidelity": 60}, expect=dict)))
                df = pd.concat(frames, ignore_index=True).drop_duplicates("obs_date", keep="last").sort_values("obs_date")
                df = df[(df["obs_date"] >= ctx.starts.get(key, ctx.start)) & (df["obs_date"] <= ctx.today)]
                out.append(FetchResult(key, df.reset_index(drop=True), source_detail="Polymarket CLOB prices-history",
                                       extra={"market_status": status}))
            except Exception as exc:
                out.append(FetchResult(key, error=f"{type(exc).__name__}: {exc}"))
        return out
