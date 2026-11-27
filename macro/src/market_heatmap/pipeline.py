"""End-to-end orchestration: hydrate -> ingest -> compute -> export -> render -> validate.

A failure in one provider (or one series) never discards data from the others:
each series is fetched, validated and written independently, and every failure
is recorded in fetch_log and surfaced in the data-quality report.
"""

from __future__ import annotations

import fcntl
import os
import time
import uuid
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path

import pandas as pd

from .calendar import (NY, daily_columns, daily_columns_since, last_completed_session, now_ny, today_ny,
                       weekly_columns, weekly_columns_since)
from .config import Config
from .database import Database, utc_now_iso
from .grid import build_grid
from .http import HttpClient
from .indicators import IndicatorSeries, compute_all
from .logging_utils import get_logger, redact
from .providers import COMPUTED_KEYS, PROVIDERS
from .providers.base import FetchContext, FetchResult
from .quality import build_quality_report, summarize
from .store import export_store, import_store

log = get_logger("pipeline")


@dataclass
class IngestSummary:
    ok: list[str] = field(default_factory=list)
    failed: dict[str, str] = field(default_factory=dict)
    counts: dict[str, dict] = field(default_factory=dict)
    seconds: float = 0.0


@contextmanager
def run_lock(path: Path):
    """Prevent two local runs from writing the database at the same time."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fh = open(path, "w")
    try:
        try:
            fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError(f"another market-heatmap run holds {path}; try again later") from None
        fh.write(str(os.getpid()))
        fh.flush()
        yield
    finally:
        fcntl.flock(fh, fcntl.LOCK_UN)
        fh.close()


class Pipeline:
    def __init__(self, cfg: Config, now: datetime | None = None, db: Database | None = None,
                 http: HttpClient | None = None, providers: dict | None = None):
        self.cfg = cfg
        self.now = now or now_ny()
        self.db = db or Database(cfg.db_path)
        self.http = http or HttpClient.from_settings(cfg.settings, cache_dir=cfg.path("cache_dir"))
        self.providers = providers if providers is not None else PROVIDERS
        self.run_id = datetime.now(NY).strftime("%Y%m%dT%H%M%S") + "-" + uuid.uuid4().hex[:6]
        self.run_errors: dict[str, str] = {}
        self.db.register_series(cfg.series.values())

    # ------------------------------------------------------------------ dates
    @property
    def today(self) -> date:
        return today_ny(self.now)

    @property
    def asof_session(self) -> date:
        return last_completed_session(self.now)

    def backfill_start(self) -> date:
        yrs = self.cfg.settings["history"].get("backfill_years", 6)
        return self.today - timedelta(days=int(365.25 * yrs))

    # -------------------------------------------------------------- hydrate
    def hydrate(self) -> dict:
        return import_store(self.db, self.cfg.path("history_dir"))

    def export(self) -> dict:
        return export_store(self.db, self.cfg.path("history_dir"))

    # --------------------------------------------------------------- ingest
    def keys_for(self, provider: str) -> list[str]:
        if provider in COMPUTED_KEYS:
            return COMPUTED_KEYS[provider]
        return [s.key for s in self.cfg.series_for_provider(provider)]

    def ingest(self, full: bool = False, only: list[str] | None = None) -> IngestSummary:
        t0 = time.time()
        summary = IngestSummary()
        overlap = self.cfg.settings["history"].get("incremental_overlap_days", 21)
        bstart = self.backfill_start()
        for name, cls in self.providers.items():
            if only and name not in only:
                continue
            keys = self.keys_for(name)
            if not keys:
                continue
            starts = {}
            for k in keys:
                last = self.db.last_obs_date(k)
                starts[k] = bstart if (full or last is None) else max(bstart, last - timedelta(days=overlap))
            ctx = FetchContext(start=bstart, end=self.asof_session, today=self.today, full=full, starts=starts)
            started = utc_now_iso()
            p_t0 = time.time()
            try:
                provider = cls(self.cfg, self.http, self.db)
                results = provider.fetch(ctx)
            except Exception as exc:  # provider-level crash: record for every series, keep going
                log.exception(f"provider {name} crashed")
                results = [FetchResult(k, error=f"provider crash: {type(exc).__name__}: {exc}") for k in keys]
            for res in results:
                self._store_result(name, res, started)
                if res.ok:
                    summary.ok.append(res.series_key)
                else:
                    summary.failed[res.series_key] = res.error or "unknown error"
            n_ok = sum(1 for r in results if r.ok)
            log.info(f"provider {name}: {n_ok}/{len(results)} series ok in {time.time() - p_t0:.1f}s")
        summary.seconds = time.time() - t0
        return summary

    def _validate_frame(self, key: str, df: pd.DataFrame) -> tuple[pd.DataFrame, int, list[str]]:
        sdef = self.cfg.series.get(key)
        problems = []
        if df is None or df.empty:
            return df, 0, problems
        df = df.copy()
        df["obs_date"] = pd.to_datetime(df["obs_date"]).dt.date
        df["value"] = pd.to_numeric(df["value"], errors="coerce")
        n0 = len(df)
        df = df.dropna(subset=["value"])
        future = df["obs_date"] > self.today
        if future.any():
            problems.append(f"{int(future.sum())} future-dated rows dropped")
        df = df[~future]
        if sdef and sdef.bounds:
            lo, hi = sdef.bounds
            bad = (df["value"] < lo) | (df["value"] > hi)
            if bad.any():
                problems.append(f"{int(bad.sum())} rows outside plausible bounds [{lo}, {hi}] rejected "
                                f"(e.g. {df.loc[bad, 'obs_date'].iloc[0]}={df.loc[bad, 'value'].iloc[0]})")
            df = df[~bad]
        df["is_backfill"] = [d < self.today - timedelta(days=7) for d in df["obs_date"]]
        return df, n0 - len(df), problems

    def _store_result(self, provider: str, res: FetchResult, started: str) -> None:
        key = res.series_key
        if res.error:
            res.error = redact(res.error)
        if not res.ok:
            self.run_errors[key] = res.error or "unknown"
            log.warning(f"{key}: FAILED - {res.error}")
            self.db.log_fetch(self.run_id, key, provider, started, "failed", error=res.error)
            return
        sdef = self.cfg.series.get(key)
        df, rejected, problems = self._validate_frame(key, res.frame)
        policy = sdef.revision_policy if sdef else "track"
        settle = self.cfg.settings.get("breadth", {}).get("settle_days", 5)
        counts = self.db.upsert_observations(key, df, policy=policy, today=self.today, settle_days=settle)
        status = "ok"
        err = "; ".join(problems) or None
        if df is None or df.empty:
            status = "ok" if "no new prices" in (res.source_detail or "") else "empty"
            err = err or (res.source_detail if status == "ok" else "source returned no observations in requested window")
        self.db.log_fetch(self.run_id, key, provider, started, status, counts=counts, error=err,
                          rows_fetched=0 if df is None else len(df), rows_rejected=rejected)
        if problems:
            log.warning(f"{key}: {'; '.join(problems)}")
        log.debug(f"{key}: {counts} via {res.source_detail}")

    # ------------------------------------------------------------- compute
    def compute(self) -> dict[str, IndicatorSeries]:
        return compute_all(self.cfg, self.db)

    # -------------------------------------------------------------- render
    def render(self, series: dict[str, IndicatorSeries] | None = None, fixture_mode: bool = False) -> dict[str, Path]:
        from .rendering.heatmap import default_footnotes, render_heatmap
        from .rendering.html import write_dashboard

        series = series or self.compute()
        disp = self.cfg.settings["display"]
        asof = self.asof_session
        dcols = daily_columns(disp.get("daily_sessions", 20), asof)       # newest first
        wcols = weekly_columns(disp.get("weekly_weeks", 17), asof)
        side = disp.get("latest_on", "right")
        if side == "right":  # read left to right: oldest ... newest
            dcols, wcols = list(reversed(dcols)), list(reversed(wcols))
        mstatus = {r["market_key"]: r for r in self.db.markets_frame().to_dict("records")}
        daily_all = build_grid(self.cfg, series, dcols, "daily", include_unavailable=True, market_status=mstatus)
        weekly_all = build_grid(self.cfg, series, wcols, "weekly", include_unavailable=True, market_status=mstatus)
        show_unavail = disp.get("show_unavailable_rows_in_png", False)
        out_dir = self.cfg.path("output_dir")
        mode = self.cfg.settings.get("colors", {}).get("mode", "directional")
        unavailable = [i.label for i in self.cfg.indicators if i.is_unavailable]
        suffix = " (FIXTURE DATA - NOT LIVE)" if fixture_mode else ""
        gen = datetime.now(NY)
        paths = {}
        for grid, kind, cols in ((daily_all, "daily", dcols), (weekly_all, "weekly", wcols)):
            g = grid
            if not show_unavail:
                g = type(grid)(kind=grid.kind, columns=grid.columns, rows=[r for r in grid.rows if not r.ind.is_unavailable],
                               asof=grid.asof)
            if kind == "daily":
                title = "Market Heat Map — Daily" + suffix
                sub = (f"Last {len(cols)} U.S. trading sessions, latest on the {side} · as of the "
                       f"{asof.strftime('%a %b %-d, %Y')} close")
            else:
                title = "Market Heat Map — Weekly" + suffix
                sub = (f"Last {len(cols)} completed U.S. trading weeks (last session of each week), latest on the {side} "
                       f"· week ending {max(cols).strftime('%a %b %-d, %Y') if cols else 'n/a'}")
            paths[kind] = render_heatmap(
                g, out_dir / f"market_heatmap_{kind}.png", title=title, subtitle=sub,
                footnotes=default_footnotes(g, unavailable if not show_unavail else [], mode, gen, fixture_mode),
                dpi=disp.get("dpi", 200), color_note=f"color mode: {mode}")
        quality = build_quality_report(self.cfg, self.db, series, asof, self.run_errors)
        qpath = out_dir / "data_quality_report.csv"
        quality.to_csv(qpath, index=False)
        paths["quality"] = qpath
        # the dashboard scrolls, so it can show a much longer range than the PNGs
        dash_start = date.fromisoformat(str(disp.get("dashboard_start", "2026-01-01")))
        ddash, wdash = daily_columns_since(dash_start, asof), weekly_columns_since(dash_start, asof)
        if side == "right":
            ddash, wdash = list(reversed(ddash)), list(reversed(wdash))
        if len(ddash) > len(dcols):
            daily_all = build_grid(self.cfg, series, ddash, "daily", include_unavailable=True, market_status=mstatus)
        if len(wdash) > len(wcols):
            weekly_all = build_grid(self.cfg, series, wdash, "weekly", include_unavailable=True, market_status=mstatus)
        notes = default_footnotes(daily_all, unavailable, mode, gen, fixture_mode)
        sources, markets = self._sources_frame(), self.db.markets_frame()
        paths["html"] = write_dashboard(
            out_dir / "market_heatmap.html", daily_all, weekly_all, quality,
            notes=notes,
            generated_at=gen, palette=self.cfg.settings["colors"]["palette"], color_mode=mode, fixture_mode=fixture_mode,
            latest_on=side,
            sources=sources, markets=markets,
            excel_name="market_heatmap.xlsx" if disp.get("excel_snapshot", True) else None)
        # the same dashboard as data, for AI Pulse's Macro tab
        from .providers.compute_curve import export_curves
        from .rendering.json_export import write_json

        paths["json"] = write_json(
            out_dir / "market_heatmap.json", daily_all, weekly_all, quality, notes=notes, generated_at=gen,
            palette=self.cfg.settings["colors"]["palette"], color_mode=mode, latest_on=side,
            sections=self.cfg.sections, fixture_mode=fixture_mode, sources=sources, markets=markets,
            curves=export_curves(self.cfg, self.db))
        if disp.get("excel_snapshot", True):
            from .rendering.excel_snapshot import write_excel_snapshot

            paths["excel"] = write_excel_snapshot(out_dir / "market_heatmap.xlsx", daily_all, weekly_all, quality,
                                                  generated_at=gen, latest_on=side, title_suffix=suffix)
        self.last_quality = quality
        log.info(f"rendered outputs to {out_dir}: " + ", ".join(p.name for p in paths.values()))
        return paths

    def _sources_frame(self) -> pd.DataFrame:
        """Per raw series: provider, id, units, coverage, last retrieval, revisions (shown on the dashboard)."""
        s = self.db.series_summary()
        s["provider_name"] = [self.cfg.providers.get(p, {}).get("name", p) for p in s["provider"]]
        s["release_lag_days"] = [self.cfg.series[k].release_lag_days if k in self.cfg.series else None
                                 for k in s["series_key"]]
        return s

    # ------------------------------------------------------------ run modes
    def run(self, command: str, full: bool = False, render: bool = True, only: list[str] | None = None) -> dict:
        self.db.start_run(self.run_id, command)
        status, summary = "ok", {}
        try:
            self.hydrate()
            ing = self.ingest(full=full, only=only)
            series = self.compute()
            summary = {"series_ok": len(ing.ok), "series_failed": len(ing.failed),
                       "failed": {k: v[:160] for k, v in ing.failed.items()}, "ingest_seconds": round(ing.seconds, 1),
                       "asof_session": self.asof_session.isoformat()}
            if render:
                self.render(series)
                summary["quality"] = summarize(self.last_quality)
            if ing.failed:
                status = "partial"
        except Exception as exc:
            status = "error"
            summary["error"] = f"{type(exc).__name__}: {exc}"
            raise
        finally:
            self.db.finish_run(self.run_id, status, summary)
            try:
                self.export()
            except Exception:
                log.exception("export of CSV store failed")
        return {"status": status, **summary}
