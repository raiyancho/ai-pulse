"""Snapshot-only sources: GPU rental marketplace prices and LLM token list prices.

Both APIs expose only *current* advertised prices, so one observation is recorded
per run date (US/Eastern).

GPU (Vast.ai): no comparable public history exists, so nothing is backfilled and
the rows fill in one day at a time from the first run.

LLM (OpenRouter): the Internet Archive's Wayback Machine has near-daily captures of
the very same endpoint (https://openrouter.ai/api/v1/models). Missing past days are
filled from those archived responses - genuine historical observations of the same
data, tagged with the capture timestamp - never by copying today's price backwards.
"""

from __future__ import annotations

import json
import statistics
from datetime import date, datetime, timedelta, timezone

from ..calendar import NY

from .base import FetchContext, FetchResult, Provider

VAST_URL = "https://console.vast.ai/api/v0/bundles/"
OPENROUTER_URL = "https://openrouter.ai/api/v1/models"
WAYBACK_CDX = "https://web.archive.org/cdx/search/cdx"
WAYBACK_RAW = "https://web.archive.org/web/{ts}id_/{url}"
ARCHIVE_SOURCE = "Internet Archive snapshot"


def daily_captures(cdx: list, url: str = OPENROUTER_URL) -> dict[date, str]:
    """Last successful capture timestamp per US/Eastern calendar day, for the exact URL only.

    cdx: Wayback CDX JSON (first row = header: timestamp, original, statuscode, ...).
    """
    if not cdx:
        return {}
    header, rows = cdx[0], cdx[1:]
    idx = {k: i for i, k in enumerate(header)}
    out: dict[date, str] = {}
    for r in rows:
        if r[idx["original"]].rstrip("/") != url.rstrip("/") or r[idx["statuscode"]] != "200":
            continue
        ts = r[idx["timestamp"]]
        d = datetime.strptime(ts, "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc).astimezone(NY).date()
        if d not in out or ts > out[d]:
            out[d] = ts
    return out


def vast_price_stats(offers: list[dict], gpu_names: set[str]) -> dict | None:
    prices = []
    for o in offers:
        if o.get("gpu_name") not in gpu_names or not o.get("rentable", True):
            continue
        n = o.get("num_gpus") or 0
        dph = o.get("dph_total")
        if not n or dph is None or dph <= 0:
            continue
        prices.append(float(dph) / float(n))
    if not prices:
        return None
    prices.sort()
    q = statistics.quantiles(prices, n=4) if len(prices) >= 2 else [prices[0]] * 3
    return {"median": statistics.median(prices), "p25": q[0], "p75": q[2], "n_offers": len(prices),
            "min": prices[0], "max": prices[-1]}


def openrouter_blended_price(models: list[dict], model_id: str, input_share: float = 0.75) -> dict | None:
    m = next((x for x in models if x.get("id") == model_id), None)
    if not m:
        return None
    p = m.get("pricing") or {}
    try:
        pin, pout = float(p["prompt"]), float(p["completion"])
    except (KeyError, TypeError, ValueError):
        return None
    if pin < 0 or pout < 0:
        return None
    blended = (input_share * pin + (1 - input_share) * pout) * 1e6  # USD per token -> USD per million tokens
    return {"blended": blended, "input_per_m": pin * 1e6, "output_per_m": pout * 1e6, "name": m.get("name")}


class VastProvider(Provider):
    name = "vast"
    MIN_OFFERS = 3

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        series = self.series()
        names = sorted({n for s in series for n in s.id.split("|")})
        query = {"gpu_name": {"in": names}, "rentable": {"eq": True}, "type": "on-demand", "limit": 3000}
        try:
            payload = self.http.get_json(VAST_URL, params={"q": json.dumps(query)}, expect=dict)
            offers = payload.get("offers")
            if not isinstance(offers, list):
                raise ValueError("Vast.ai response missing 'offers' list")
        except Exception as exc:
            return [FetchResult(s.key, error=f"{type(exc).__name__}: {exc}") for s in series]
        out = []
        for s in series:
            st = vast_price_stats(offers, set(s.id.split("|")))
            if not st or st["n_offers"] < self.MIN_OFFERS:
                out.append(FetchResult(s.key, error=f"insufficient offers ({0 if not st else st['n_offers']}) for {s.id}"))
                continue
            meta = {k: round(v, 4) if isinstance(v, float) else v for k, v in st.items()}
            meta["filters"] = "rentable, on-demand"
            out.append(FetchResult(s.key, self.frame([ctx.today], [st["median"]], [meta]), source_detail="Vast.ai bundles search"))
        return out


class OpenRouterProvider(Provider):
    name = "openrouter"

    def fetch(self, ctx: FetchContext) -> list[FetchResult]:
        series = self.series()
        try:
            payload = self.http.get_json(OPENROUTER_URL, expect=dict)
            models = payload.get("data")
            if not isinstance(models, list):
                raise ValueError("OpenRouter response missing 'data' list")
        except Exception as exc:
            return [FetchResult(s.key, error=f"{type(exc).__name__}: {exc}") for s in series]
        archived, archive_note = {}, ""
        if self.cfg.settings.get("snapshots", {}).get("openrouter_archive_backfill", True):
            try:
                archived = self._archive_rows(series, models, ctx)
            except Exception as exc:  # the archive is a bonus: never fail the live fetch because of it
                archive_note = f"; archive backfill skipped ({type(exc).__name__}: {exc})"
        out = []
        for s in series:
            rows = list(archived.get(s.key, []))
            pr = openrouter_blended_price(models, s.id)
            if pr is not None:
                meta = {k: (round(v, 6) if isinstance(v, float) else v) for k, v in pr.items()}
                rows.append((ctx.today, pr["blended"], {**meta, "source": "live"}))
            if not rows:
                out.append(FetchResult(s.key, error=f"model {s.id} not listed (or unpriced) on OpenRouter"))
                continue
            dates, vals, metas = zip(*rows)
            n_arch = len(rows) - (pr is not None)
            out.append(FetchResult(s.key, self.frame(dates, vals, metas),
                                   source_detail="OpenRouter /api/v1/models"
                                   + (f" + {n_arch} archived day(s)" if n_arch else "") + archive_note))
        return out

    def _archive_rows(self, series, live_models: list[dict], ctx: FetchContext) -> dict[str, list]:
        """Fill past days missing from the database using Wayback captures of the same endpoint."""
        created = [m.get("created") for m in live_models if m.get("id") in {s.id for s in series} and m.get("created")]
        max_days = int(self.cfg.settings.get("snapshots", {}).get("archive_max_days", 400))
        start = ctx.today - timedelta(days=max_days)
        if created:  # a model has no price before it was listed
            start = max(start, datetime.fromtimestamp(min(created), tz=timezone.utc).astimezone(NY).date())
        have = {}
        for s in series:
            rows = self.db.conn.execute("SELECT obs_date FROM observations WHERE series_key=?", (s.key,)).fetchall()
            have[s.key] = {date.fromisoformat(r[0]) for r in rows}
        cdx = self.http.get_json(WAYBACK_CDX, params={
            "url": OPENROUTER_URL.split("://", 1)[1], "from": start.strftime("%Y%m%d"),
            "to": ctx.today.strftime("%Y%m%d"), "output": "json", "fl": "timestamp,original,statuscode",
            "filter": "statuscode:200"}, expect=list)
        out: dict[str, list] = {}
        for d, ts in sorted(daily_captures(cdx).items()):
            if d >= ctx.today or all(d in have[s.key] for s in series):
                continue  # today comes from the live API; skip days already stored
            raw = self.http.get_json(WAYBACK_RAW.format(ts=ts, url=OPENROUTER_URL), expect=dict, cache_ttl=30 * 86400)
            models = raw.get("data") if isinstance(raw.get("data"), list) else []
            for s in series:
                if d in have[s.key]:
                    continue
                pr = openrouter_blended_price(models, s.id)
                if pr is not None:
                    meta = {k: (round(v, 6) if isinstance(v, float) else v) for k, v in pr.items()}
                    out.setdefault(s.key, []).append((d, pr["blended"], {**meta, "source": ARCHIVE_SOURCE, "capture": ts}))
        return out
