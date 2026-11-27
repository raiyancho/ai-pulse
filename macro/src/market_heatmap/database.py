"""SQLite persistence.

Tables
------
series             metadata for each raw upstream series
observations       raw source observations, one row per (series, obs_date, vintage)
indicator_values   transformed heatmap values (fully recomputed each run)
fetch_log          per-series fetch attempts (status, counts, error)
runs               one row per CLI run
prediction_markets market metadata (question, rules, status, result)

Revision policies (per series)
------------------------------
track      append-only. A changed value for an existing obs_date is stored as a NEW
           row with vintage_date = retrieval date and status 'revised'; the original
           vintage is never overwritten.
overwrite  one row per obs_date; value replaced when the source changes it (used for
           Yahoo adjusted prices, which are mechanically re-based on dividends/splits,
           and for model estimates such as ACM that the publisher re-estimates).
settle     like overwrite, but rows older than `settle_days` are frozen (used for
           values computed by this project, e.g. breadth, so history recorded at the
           time is preserved).
"""

from __future__ import annotations

import json
import math
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Iterable

import pandas as pd

SCHEMA = """
CREATE TABLE IF NOT EXISTS series (
    series_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    source_series_id TEXT,
    name TEXT,
    unit TEXT,
    frequency TEXT,
    revision_policy TEXT,
    notes TEXT
);
CREATE TABLE IF NOT EXISTS observations (
    series_key   TEXT NOT NULL,
    obs_date     TEXT NOT NULL,
    value        REAL NOT NULL,
    vintage_date TEXT NOT NULL,
    retrieved_at TEXT NOT NULL,
    published_at TEXT,
    is_backfill  INTEGER NOT NULL DEFAULT 0,
    status       TEXT NOT NULL DEFAULT 'ok',
    meta         TEXT,
    PRIMARY KEY (series_key, obs_date, vintage_date)
);
CREATE INDEX IF NOT EXISTS ix_obs_series_date ON observations(series_key, obs_date);
CREATE TABLE IF NOT EXISTS indicator_values (
    indicator_id   TEXT NOT NULL,
    obs_date       TEXT NOT NULL,
    value          REAL NOT NULL,
    available_date TEXT,
    computed_at    TEXT NOT NULL,
    PRIMARY KEY (indicator_id, obs_date)
);
CREATE TABLE IF NOT EXISTS fetch_log (
    run_id        TEXT NOT NULL,
    series_key    TEXT NOT NULL,
    provider      TEXT,
    started_at    TEXT,
    finished_at   TEXT,
    status        TEXT,
    rows_fetched  INTEGER,
    rows_inserted INTEGER,
    rows_revised  INTEGER,
    rows_rejected INTEGER,
    error         TEXT
);
CREATE INDEX IF NOT EXISTS ix_fetch_log_series ON fetch_log(series_key, started_at);
CREATE TABLE IF NOT EXISTS runs (
    run_id       TEXT PRIMARY KEY,
    command      TEXT,
    started_at   TEXT,
    finished_at  TEXT,
    status       TEXT,
    summary      TEXT
);
CREATE TABLE IF NOT EXISTS prediction_markets (
    market_key   TEXT PRIMARY KEY,
    platform     TEXT NOT NULL,
    market_id    TEXT NOT NULL,
    question     TEXT,
    outcome      TEXT,
    rules        TEXT,
    probability_method TEXT,
    status       TEXT,
    close_time   TEXT,
    result       TEXT,
    url          TEXT,
    last_checked_at TEXT,
    meta         TEXT
);
"""

VALUE_DECIMALS = 8


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _norm(v: float) -> float:
    return float(round(float(v), VALUE_DECIMALS))


def _differs(a: float, b: float, rel_tol: float = 1e-9) -> bool:
    return abs(a - b) > rel_tol * max(1.0, abs(a), abs(b))


class Database:
    def __init__(self, path: Path | str):
        self.path = Path(path)
        if str(path) != ":memory:":
            self.path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(path))
        self.conn.execute("PRAGMA foreign_keys=ON")
        self.conn.execute("PRAGMA journal_mode=WAL" if str(path) != ":memory:" else "PRAGMA journal_mode=MEMORY")
        self.conn.executescript(SCHEMA)

    def close(self) -> None:
        self.conn.close()

    @contextmanager
    def tx(self):
        try:
            yield self.conn
            self.conn.commit()
        except Exception:
            self.conn.rollback()
            raise

    # ------------------------------------------------------------- metadata
    def register_series(self, defs: Iterable) -> None:
        with self.tx() as c:
            c.executemany(
                "INSERT INTO series(series_key, provider, source_series_id, name, unit, frequency, revision_policy, notes) "
                "VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(series_key) DO UPDATE SET provider=excluded.provider, "
                "source_series_id=excluded.source_series_id, name=excluded.name, unit=excluded.unit, "
                "frequency=excluded.frequency, revision_policy=excluded.revision_policy, notes=excluded.notes",
                [(d.key, d.provider, d.id, d.name, d.unit, d.frequency, d.revision_policy, d.notes) for d in defs],
            )

    # ---------------------------------------------------------- observations
    def _latest_versions(self, series_key: str) -> dict[str, tuple[float, str]]:
        rows = self.conn.execute(
            "SELECT obs_date, value, vintage_date FROM observations o WHERE series_key=? AND vintage_date = "
            "(SELECT MAX(vintage_date) FROM observations i WHERE i.series_key=o.series_key AND i.obs_date=o.obs_date)",
            (series_key,),
        ).fetchall()
        return {r[0]: (r[1], r[2]) for r in rows}

    def upsert_observations(self, series_key: str, frame: pd.DataFrame, *, policy: str = "track",
                            retrieved_at: str | None = None, today: date | None = None, is_backfill: bool = False,
                            settle_days: int = 5, rel_tol: float | None = None) -> dict[str, int]:
        """Insert observations idempotently according to the revision policy.

        frame columns: obs_date (date/str), value (float); optional: meta (dict/str), published_at (str).
        rel_tol: relative change below which a re-fetched value counts as unchanged. Defaults to 1e-9,
        or 1e-5 for the overwrite policy (Yahoo re-computes adjusted closes with ~1e-7 float noise on
        every request; genuine dividend/split re-basing moves values by >1e-3).
        Returns counts: inserted, revised, updated, unchanged, skipped_nan, frozen.
        """
        if rel_tol is None:
            rel_tol = 1e-5 if policy == "overwrite" else 1e-9
        retrieved_at = retrieved_at or utc_now_iso()
        today = today or datetime.now(timezone.utc).date()
        vintage = today.isoformat()
        counts = dict(inserted=0, revised=0, updated=0, unchanged=0, skipped_nan=0, frozen=0)
        if frame is None or frame.empty:
            return counts
        existing = self._latest_versions(series_key)
        settle_cutoff = (today - timedelta(days=settle_days)).isoformat()
        inserts, updates = [], []
        seen = set()
        for row in frame.itertuples(index=False):
            obs = row.obs_date.isoformat() if hasattr(row.obs_date, "isoformat") else str(row.obs_date)[:10]
            if obs in seen:
                continue
            seen.add(obs)
            v = row.value
            if v is None or (isinstance(v, float) and (math.isnan(v) or math.isinf(v))):
                counts["skipped_nan"] += 1
                continue
            v = _norm(v)
            meta = getattr(row, "meta", None)
            if isinstance(meta, dict):
                meta = json.dumps(meta, sort_keys=True, default=str)
            elif meta is not None and not isinstance(meta, str):
                meta = None if (isinstance(meta, float) and math.isnan(meta)) else str(meta)
            published = getattr(row, "published_at", None)
            published = None if (published is None or (isinstance(published, float) and math.isnan(published))) else str(published)
            prev = existing.get(obs)
            row_bf = getattr(row, "is_backfill", None)
            bf = int(is_backfill if row_bf is None else bool(row_bf))
            if prev is None:
                inserts.append((series_key, obs, v, vintage, retrieved_at, published, bf, "ok", meta))
                counts["inserted"] += 1
                continue
            prev_val, prev_vintage = prev
            if not _differs(prev_val, v, rel_tol):
                counts["unchanged"] += 1
                continue
            if policy == "track":
                if prev_vintage == vintage:
                    updates.append((v, retrieved_at, published, meta, series_key, obs, vintage))
                    counts["updated"] += 1
                else:
                    inserts.append((series_key, obs, v, vintage, retrieved_at, published, 0, "revised", meta))
                    counts["revised"] += 1
            elif policy == "settle" and obs < settle_cutoff:
                counts["frozen"] += 1
            else:  # overwrite, or settle within the settle window
                updates.append((v, retrieved_at, published, meta, series_key, obs, prev_vintage))
                counts["updated"] += 1
        with self.tx() as c:
            c.executemany("INSERT OR REPLACE INTO observations(series_key, obs_date, value, vintage_date, retrieved_at, "
                          "published_at, is_backfill, status, meta) VALUES (?,?,?,?,?,?,?,?,?)", inserts)
            c.executemany("UPDATE observations SET value=?, retrieved_at=?, published_at=?, meta=? "
                          "WHERE series_key=? AND obs_date=? AND vintage_date=?", updates)
        return counts

    def last_obs_date(self, series_key: str) -> date | None:
        r = self.conn.execute("SELECT MAX(obs_date) FROM observations WHERE series_key=?", (series_key,)).fetchone()
        return date.fromisoformat(r[0]) if r and r[0] else None

    def get_series(self, series_key: str, *, as_of_vintage: str | None = None) -> pd.Series:
        """Latest-vintage values (or values known as of a vintage date) indexed by obs_date (Timestamp)."""
        if as_of_vintage:
            q = ("SELECT obs_date, value FROM observations o WHERE series_key=? AND vintage_date = (SELECT MAX(vintage_date) "
                 "FROM observations i WHERE i.series_key=o.series_key AND i.obs_date=o.obs_date AND i.vintage_date<=?) ORDER BY obs_date")
            rows = self.conn.execute(q, (series_key, as_of_vintage)).fetchall()
        else:
            q = ("SELECT obs_date, value FROM observations o WHERE series_key=? AND vintage_date = (SELECT MAX(vintage_date) "
                 "FROM observations i WHERE i.series_key=o.series_key AND i.obs_date=o.obs_date) ORDER BY obs_date")
            rows = self.conn.execute(q, (series_key,)).fetchall()
        if not rows:
            return pd.Series(dtype=float, name=series_key)
        idx = pd.to_datetime([r[0] for r in rows])
        return pd.Series([r[1] for r in rows], index=idx, name=series_key, dtype=float)

    def get_series_detail(self, series_key: str) -> pd.DataFrame:
        return pd.read_sql_query(
            "SELECT * FROM observations WHERE series_key=? ORDER BY obs_date, vintage_date", self.conn, params=(series_key,))

    def series_summary(self) -> pd.DataFrame:
        return pd.read_sql_query(
            "SELECT s.series_key, s.provider, s.source_series_id, s.name, s.unit, s.frequency, s.revision_policy, "
            "COUNT(o.obs_date) AS n_rows, MIN(o.obs_date) AS first_obs, MAX(o.obs_date) AS last_obs, "
            "MAX(o.retrieved_at) AS last_retrieved, SUM(o.status='revised') AS n_revisions, "
            "SUM(o.is_backfill) AS n_backfilled FROM series s LEFT JOIN observations o ON o.series_key=s.series_key "
            "GROUP BY s.series_key ORDER BY s.provider, s.series_key", self.conn)

    def latest_meta(self, series_key: str) -> dict:
        r = self.conn.execute("SELECT meta FROM observations WHERE series_key=? ORDER BY obs_date DESC, vintage_date DESC LIMIT 1",
                              (series_key,)).fetchone()
        try:
            return json.loads(r[0]) if r and r[0] else {}
        except ValueError:
            return {}

    def duplicate_count(self) -> int:
        r = self.conn.execute("SELECT COUNT(*) FROM (SELECT series_key, obs_date, vintage_date, COUNT(*) c FROM observations "
                              "GROUP BY 1,2,3 HAVING c>1)").fetchone()
        return int(r[0])

    # ------------------------------------------------------------- indicators
    def replace_indicator_values(self, indicator_id: str, frame: pd.DataFrame) -> None:
        computed = utc_now_iso()
        rows = []
        for r in frame.itertuples(index=False):
            if r.value is None or (isinstance(r.value, float) and (math.isnan(r.value) or math.isinf(r.value))):
                continue
            rows.append((indicator_id, str(r.obs_date)[:10], float(r.value),
                         None if r.available_date is None else str(r.available_date)[:10], computed))
        with self.tx() as c:
            c.execute("DELETE FROM indicator_values WHERE indicator_id=?", (indicator_id,))
            c.executemany("INSERT INTO indicator_values VALUES (?,?,?,?,?)", rows)

    def get_indicator_values(self, indicator_id: str | None = None) -> pd.DataFrame:
        if indicator_id:
            return pd.read_sql_query("SELECT * FROM indicator_values WHERE indicator_id=? ORDER BY obs_date", self.conn,
                                     params=(indicator_id,))
        return pd.read_sql_query("SELECT * FROM indicator_values ORDER BY indicator_id, obs_date", self.conn)

    # -------------------------------------------------------------- run logs
    def start_run(self, run_id: str, command: str) -> None:
        with self.tx() as c:
            c.execute("INSERT OR REPLACE INTO runs(run_id, command, started_at, status) VALUES (?,?,?,?)",
                      (run_id, command, utc_now_iso(), "running"))

    def finish_run(self, run_id: str, status: str, summary: dict) -> None:
        with self.tx() as c:
            c.execute("UPDATE runs SET finished_at=?, status=?, summary=? WHERE run_id=?",
                      (utc_now_iso(), status, json.dumps(summary, default=str), run_id))

    def log_fetch(self, run_id: str, series_key: str, provider: str, started_at: str, status: str,
                  counts: dict | None = None, error: str | None = None, rows_fetched: int = 0, rows_rejected: int = 0) -> None:
        counts = counts or {}
        with self.tx() as c:
            c.execute("INSERT INTO fetch_log VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                      (run_id, series_key, provider, started_at, utc_now_iso(), status, rows_fetched,
                       counts.get("inserted", 0), counts.get("revised", 0), rows_rejected, error))

    def last_fetch(self, series_key: str) -> dict | None:
        cur = self.conn.execute("SELECT * FROM fetch_log WHERE series_key=? ORDER BY started_at DESC, rowid DESC LIMIT 1",
                                (series_key,))
        r = cur.fetchone()
        if not r:
            return None
        return dict(zip([d[0] for d in cur.description], r))

    def last_successful_fetch(self, series_key: str) -> str | None:
        r = self.conn.execute("SELECT MAX(finished_at) FROM fetch_log WHERE series_key=? AND status='ok'", (series_key,)).fetchone()
        return r[0] if r else None

    # --------------------------------------------------- prediction markets
    def upsert_market(self, rec: dict) -> None:
        cols = ["market_key", "platform", "market_id", "question", "outcome", "rules", "probability_method", "status",
                "close_time", "result", "url", "last_checked_at", "meta"]
        vals = [rec.get(k) if k != "meta" else json.dumps(rec.get("meta") or {}, default=str) for k in cols]
        with self.tx() as c:
            c.execute(f"INSERT OR REPLACE INTO prediction_markets({','.join(cols)}) VALUES ({','.join('?' * len(cols))})", vals)

    def get_market(self, market_key: str) -> dict | None:
        cur = self.conn.execute("SELECT * FROM prediction_markets WHERE market_key=?", (market_key,))
        r = cur.fetchone()
        return dict(zip([d[0] for d in cur.description], r)) if r else None

    def markets_frame(self) -> pd.DataFrame:
        return pd.read_sql_query("SELECT * FROM prediction_markets ORDER BY market_key", self.conn)
