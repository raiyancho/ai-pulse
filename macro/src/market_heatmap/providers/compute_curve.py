"""Polymarket compute markets: the market's forward curve for GPU rental prices (Gamma + CLOB public APIs; no auth).

Since November 22, 2026 Polymarket lists one event per contract month for each of NVIDIA's H100, H200, B200 and B300
("H100 average rental price in December 2026?"), out to December 2028. Each event is a ladder of yes/no markets
("Above $2.80", "Above $2.90", ...) that settle on that month's average of Ornn's daily OCPI index for the chip, the same
index as the ornn:* rows. polymarket.com/compute turns each ladder into one number, the PIRP (Polymarket-implied
Rental Price).

    GET https://gamma-api.polymarket.com/events?series_slug=<chip>-average-rental-price&closed=false&limit=50

Polymarket publishes no formula for the PIRP; this reproduces it. Each market's displayed Yes price is read as
P(month's average > strike). The probabilities are made non-increasing in the strike (adjacent violators pooled), and the
distribution is interpolated linearly between strikes. The PIRP is then the mean of its middle 60%: the average of the
20th to 80th percentiles. Checked against the site on November 26, 2026 at 21:54 ET, it matched 31 of 32 chip-months
to the cent; the other was 1 cent off. The site's "Likely range" is the 25th to 75th percentile of the same
distribution, exact for all four chips.

A row tracks a constant horizon rather than a contract that expires: the PIRP `tenor_days` after the date (365 by
default), interpolated linearly between the two contract months around it. Each month's average is placed at the middle
of that month. Each run stores one snapshot, dated the run date, from the markets' current prices. While a row has nothing
stored before the run date (its first run), the days before are filled once from each market's CLOB price history (the
last point of each US/Eastern day, as for the other Polymarket rows), a few hundred requests per chip. A new market opens
at a seeded 50 cents and sits there until someone trades, sometimes for hours; that opening run is left out, so the
launch day (November 22, 2026) has no value:

    GET https://clob.polymarket.com/prices-history?market=<Yes token>&interval=max&fidelity=60
"""

from __future__ import annotations

import json
import re
from calendar import monthrange
from datetime import date, datetime, timedelta

from ..calendar import NY
from .base import FetchContext, FetchResult, Provider
from .polymarket import CLOB, GAMMA, _loads, outcome_token, parse_history

TRIM = 0.20             # PIRP: the mean of the 20th to 80th percentiles
LIKELY = (0.25, 0.75)   # the site's "Likely range"
MIN_STRIKES = 3         # fewer markets than this is not a distribution
STRIKE = re.compile(r"\babove\s*\$\s*([\d,]*\.?\d+)", re.I)
MONTHS = {m: i for i, m in enumerate(["january", "february", "march", "april", "may", "june", "july", "august",
                                       "september", "october", "november", "december"], 1)}
SLUG_MONTH = re.compile(r"-in-([a-z]+)-(\d{4})$")
HISTORY_SOURCE = "CLOB price history"
SEED = 0.5              # a new market's opening price, before anyone trades


def rungs(event: dict) -> list[dict]:
    """The event's "Above $X" markets: strike, displayed Yes price (None if unpriced) and the market itself."""
    out = []
    for m in event.get("markets") or []:
        k = STRIKE.search(str(m.get("groupItemTitle") or m.get("question") or ""))
        if not k:
            continue
        outcomes, prices = _loads(m.get("outcomes")) or [], _loads(m.get("outcomePrices")) or []
        try:
            p = float(prices[outcomes.index("Yes")]) if "Yes" in outcomes and len(prices) == len(outcomes) else None
        except (TypeError, ValueError):
            p = None
        out.append({"strike": float(k.group(1).replace(",", "")), "price": p, "market": m})
    return out


def monotone(points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """(strike, P(above)) by strike, made non-increasing: a higher strike can't be likelier to be exceeded than a lower
    one, so adjacent violators are pooled into their average."""
    blocks: list[tuple[float, int, list[float]]] = []
    for k, p in sorted(points):
        blocks.append((min(1.0, max(0.0, p)), 1, [k]))
        while len(blocks) > 1 and blocks[-2][0] < blocks[-1][0]:
            (pb, wb, kb), (pa, wa, ka) = blocks.pop(), blocks.pop()
            blocks.append(((pa * wa + pb * wb) / (wa + wb), wa + wb, ka + kb))
    return [(k, p) for p, _, ks in blocks for k in ks]


def ladder(event: dict) -> list[tuple[float, float]]:
    """(strike, P(month's average > strike)) for each priced "Above $X" market, by strike, never rising with the strike."""
    return monotone([(r["strike"], r["price"]) for r in rungs(event) if r["price"] is not None])


def quantile(lad: list[tuple[float, float]], q: float) -> float:
    """The q-quantile of the month's average: the CDF (1 - P(above)) interpolated linearly between strikes."""
    ks, cdf = [k for k, _ in lad], [1 - s for _, s in lad]
    if q <= cdf[0]:
        return ks[0]
    for i in range(1, len(ks)):
        if cdf[i] >= q:
            if cdf[i] == cdf[i - 1]:
                return ks[i]
            return ks[i - 1] + (q - cdf[i - 1]) / (cdf[i] - cdf[i - 1]) * (ks[i] - ks[i - 1])
    return ks[-1]


def trimmed_mean(lad: list[tuple[float, float]], trim: float = TRIM) -> float:
    """The mean of the quantiles from `trim` to 1 - `trim`. Exact: the quantile function is linear between strikes."""
    ks, cdf = [k for k, _ in lad], [1 - s for _, s in lad]
    # Pieces (q0, q1, k0, k1) of the quantile function: flat at the lowest strike below cdf[0], linear between strikes,
    # flat at the highest strike above cdf[-1].
    pieces = [(0.0, cdf[0], ks[0], ks[0])]
    pieces += [(cdf[i - 1], cdf[i], ks[i - 1], ks[i]) for i in range(1, len(ks)) if cdf[i] > cdf[i - 1]]
    pieces.append((cdf[-1], 1.0, ks[-1], ks[-1]))
    lo_q, hi_q, total = trim, 1 - trim, 0.0
    for q0, q1, k0, k1 in pieces:
        lo, hi = max(lo_q, q0), min(hi_q, q1)
        if hi > lo:
            at_lo, at_hi = (k0 + (k1 - k0) * (q - q0) / (q1 - q0) for q in (lo, hi))
            total += (hi - lo) * (at_lo + at_hi) / 2
    return total / (hi_q - lo_q)


def contract_month(event: dict) -> date | None:
    """The month whose average the event settles on: from the slug ("...-in-december-2026"), else its end date (ET)."""
    m = SLUG_MONTH.search(str(event.get("slug") or ""))
    if m and m.group(1) in MONTHS:
        return date(int(m.group(2)), MONTHS[m.group(1)], 1)
    if event.get("endDate"):
        d = datetime.fromisoformat(str(event["endDate"]).replace("Z", "+00:00")).astimezone(NY).date()
        return date(d.year, d.month, 1)
    return None


def curve_point(month: date, lad: list[tuple[float, float]], event_id=None) -> dict | None:
    if len(lad) < MIN_STRIKES:
        return None
    return {"month": month, "pirp": trimmed_mean(lad), "p25": quantile(lad, LIKELY[0]), "p75": quantile(lad, LIKELY[1]),
            "strikes": len(lad), "event_id": None if event_id is None else str(event_id)}


def curve(events: list[dict]) -> list[dict]:
    """One point per contract month, by month, from the current prices: the PIRP and the likely range."""
    out = {}
    for e in events:
        month = contract_month(e)
        pt = month and curve_point(month, ladder(e), e.get("id"))
        if pt:
            out[month] = pt
    return [out[m] for m in sorted(out)]


def history_curves(events: list[dict], histories: dict[str, dict[date, float]], days: list[date]) -> dict[date, list[dict]]:
    """The curve on each of `days` from the markets' daily price histories (Yes token -> {ET date: price}): each market's
    last price on or before the day; markets not trading yet are left out."""
    out = {}
    for d in days:
        pts = {}
        for e in events:
            month, raw = contract_month(e), []
            for r in rungs(e):
                h = histories.get(_yes_token(r["market"]) or "", {})
                seen = [t for t in h if t <= d]
                if seen:
                    raw.append((r["strike"], h[max(seen)]))
            pt = month and curve_point(month, monotone(raw), e.get("id"))
            if pt:
                pts[month] = pt
        out[d] = [pts[m] for m in sorted(pts)]
    return out


def traded_history(payload: dict) -> dict[date, float]:
    """A market's daily prices (last point of each ET day) from its CLOB history, without the opening 50-cent seed."""
    hist = payload.get("history") or []
    first = next((i for i, h in enumerate(hist) if h.get("p") is not None and float(h["p"]) != SEED), len(hist))
    df = parse_history({"history": hist[first:]})
    return dict(zip(df["obs_date"], df["value"]))


def _yes_token(market: dict) -> str | None:
    try:
        return outcome_token(market, "Yes")
    except ValueError:
        return None


def _mid_month(m: date) -> float:
    return m.toordinal() + (monthrange(m.year, m.month)[1] - 1) / 2


def at_horizon(points: list[dict], target: date) -> tuple[float, dict, dict, float] | None:
    """The PIRP on `target`, interpolated between the contract months around it (mid-month), or None off the curve."""
    t = target.toordinal()
    for a, b in zip(points, points[1:]):
        xa, xb = _mid_month(a["month"]), _mid_month(b["month"])
        if xa <= t <= xb:
            w = (t - xa) / (xb - xa)
            return a["pirp"] + w * (b["pirp"] - a["pirp"]), a, b, w
    return None


def horizon_meta(points: list[dict], target: date, a: dict, b: dict, w: float) -> dict:
    return {"target": target.isoformat(), "between": [f"{a['month']:%Y-%m}", f"{b['month']:%Y-%m}"], "weight": round(w, 4),
            "curve": {f"{p['month']:%Y-%m}": round(p["pirp"], 4) for p in points},
            "likely_range": {f"{p['month']:%Y-%m}": [round(p["p25"], 4), round(p["p75"], 4)] for p in points}}


class PolymarketComputeProvider(Provider):
    name = "polymarket_compute"

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        out, events_by_slug, history_by_slug = [], {}, {}
        for s in self.series():
            slug, tenor = s.id, int(s.extra.get("tenor_days", 365))
            try:
                if slug not in events_by_slug:
                    events = self.http.get_json(f"{GAMMA}/events", params={
                        "series_slug": slug, "closed": "false", "limit": 50}, expect=list)
                    events_by_slug[slug] = [e for e in events if e.get("seriesSlug") == slug]
                events = events_by_slug[slug]
                rows, notes = [], []
                if not self._stored_before(s.key, ctx.today):
                    try:
                        if slug not in history_by_slug:
                            history_by_slug[slug] = self._histories(events)
                        rows += self._history_rows(events, history_by_slug[slug], s.key, tenor, ctx)
                    except Exception as exc:  # the backfill is a bonus: never fail the live snapshot because of it
                        notes.append(f"history backfill skipped ({type(exc).__name__}: {exc})")
                pts, target = curve(events), ctx.today + timedelta(days=tenor)
                hit = at_horizon(pts, target)
                if hit is None:
                    span = f"{pts[0]['month']:%b %Y} to {pts[-1]['month']:%b %Y}" if pts else "no priced months"
                    raise ValueError(f"the {slug} curve ({span}) does not reach {target}")
                value, a, b, w = hit
                rows.append((ctx.today, value, {**horizon_meta(pts, target, a, b, w), "source": "live"}))
                dates, values, metas = zip(*rows)
                detail = f"Polymarket Gamma events ({slug}, {len(pts)} contract months)"
                if len(rows) > 1:
                    detail += f" + {len(rows) - 1} day(s) from {HISTORY_SOURCE}"
                out.append(FetchResult(s.key, self.frame(dates, values, metas), source_detail="; ".join([detail, *notes])))
            except Exception as exc:
                out.append(FetchResult(s.key, error=f"{type(exc).__name__}: {exc}"))
        return out

    def _stored_before(self, key: str, day: date) -> bool:
        r = self.db.conn.execute("SELECT 1 FROM observations WHERE series_key=? AND obs_date<? LIMIT 1",
                                 (key, day.isoformat())).fetchone()
        return r is not None

    def _histories(self, events: list[dict]) -> dict[str, dict[date, float]]:
        out = {}
        for e in events:
            for r in rungs(e):
                token = _yes_token(r["market"])
                if token and token not in out:
                    out[token] = traded_history(self.http.get_json(f"{CLOB}/prices-history", params={
                        "market": token, "interval": "max", "fidelity": 60}, expect=dict))
        return out

    def _history_rows(self, events, histories, key: str, tenor: int, ctx: FetchContext) -> list[tuple]:
        start = ctx.starts.get(key, ctx.start)
        days = sorted({d for h in histories.values() for d in h if start <= d < ctx.today})
        rows = []
        for d, pts in history_curves(events, histories, days).items():
            target = d + timedelta(days=tenor)
            hit = at_horizon(pts, target)
            if hit:
                value, a, b, w = hit
                rows.append((d, value, {**horizon_meta(pts, target, a, b, w), "source": HISTORY_SOURCE}))
        return rows


def export_curves(cfg, db) -> list[dict]:
    """Each chip's latest stored curve, for AI Pulse's Compute curve view: the PIRP and likely range for every contract
    month (from the latest observation's meta), the value at the row's horizon, and the chip's latest Ornn index (the
    series' `spot`). Chips with nothing stored are left out."""
    out, seen = [], set()
    for s in cfg.series_for_provider(PolymarketComputeProvider.name):
        r = db.conn.execute("SELECT obs_date, value, retrieved_at, meta FROM observations WHERE series_key=? "
                            "ORDER BY obs_date DESC, vintage_date DESC LIMIT 1", (s.key,)).fetchone()
        try:
            meta = json.loads(r[3]) if r and r[3] else {}
        except ValueError:
            meta = {}
        if s.id in seen or not meta.get("curve"):
            continue
        seen.add(s.id)
        spot_key = s.extra.get("spot")
        spot = db.get_series(spot_key).dropna() if spot_key else None
        has_spot = spot is not None and len(spot) > 0
        ranges = meta.get("likely_range") or {}
        out.append({
            "chip": str(s.extra.get("chip") or s.id.split("-")[0].upper()), "series": s.key, "date": r[0],
            "retrievedAt": r[2], "source": meta.get("source") or "live", "target": meta.get("target"), "horizon": r[1],
            "spot": float(spot.iloc[-1]) if has_spot else None,
            "spotDate": spot.index[-1].date().isoformat() if has_spot else None, "spotSeries": spot_key,
            "months": [{"month": m, "pirp": v, "p25": (ranges.get(m) or [None, None])[0],
                        "p75": (ranges.get(m) or [None, None])[1]} for m, v in sorted(meta["curve"].items())],
        })
    return out
