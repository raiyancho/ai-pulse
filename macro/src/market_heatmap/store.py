"""Durable, git-friendly persistence of the database as sorted CSV files.

GitHub-hosted runners start with an empty disk, so the SQLite file is treated as
a working copy: at the start of every run it is (re)hydrated from
data/history/**/*.csv and at the end every table that must survive is exported
back. CSVs are written deterministically (sorted, fixed float format) and only
when their content changed, so daily commits contain small text diffs.
"""

from __future__ import annotations

import csv
import io
import re
from pathlib import Path

import pandas as pd

from .database import Database
from .logging_utils import get_logger

log = get_logger("store")

OBS_COLS = ["obs_date", "value", "vintage_date", "retrieved_at", "published_at", "is_backfill", "status", "meta"]
MARKET_COLS = ["market_key", "platform", "market_id", "question", "outcome", "rules", "probability_method", "status",
               "close_time", "result", "url", "last_checked_at", "meta"]
RUN_COLS = ["run_id", "command", "started_at", "finished_at", "status", "summary"]


def safe_name(series_key: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", series_key).strip("_")


def _fmt(v) -> str:
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return ""
    if isinstance(v, float):
        return repr(round(v, 8))
    return str(v)


def _write_if_changed(path: Path, rows: list[list], header: list[str]) -> bool:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(header)
    for r in rows:
        w.writerow([_fmt(x) for x in r])
    text = buf.getvalue()
    if path.exists() and path.read_text() == text:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    return True


def export_store(db: Database, history_dir: Path) -> dict[str, int]:
    """Write observations (one CSV per series), market metadata and the run log."""
    series_dir = history_dir / "series"
    changed = 0
    index_rows = []
    keys = [r[0] for r in db.conn.execute("SELECT DISTINCT series_key FROM observations ORDER BY series_key")]
    for key in keys:
        fname = safe_name(key) + ".csv"
        index_rows.append([key, fname])
        rows = db.conn.execute(
            f"SELECT {', '.join(OBS_COLS)} FROM observations WHERE series_key=? ORDER BY obs_date, vintage_date", (key,)
        ).fetchall()
        changed += _write_if_changed(series_dir / fname, [list(r) for r in rows], OBS_COLS)
    changed += _write_if_changed(history_dir / "series_index.csv", index_rows, ["series_key", "file"])
    mrows = db.conn.execute(f"SELECT {', '.join(MARKET_COLS)} FROM prediction_markets ORDER BY market_key").fetchall()
    changed += _write_if_changed(history_dir / "prediction_markets.csv", [list(r) for r in mrows], MARKET_COLS)
    rrows = db.conn.execute(f"SELECT {', '.join(RUN_COLS)} FROM runs ORDER BY started_at, run_id").fetchall()
    changed += _write_if_changed(history_dir / "runs.csv", [list(r) for r in rrows], RUN_COLS)
    log.info(f"exported store: {len(keys)} series, {changed} file(s) changed")
    return {"series": len(keys), "files_changed": changed}


def import_store(db: Database, history_dir: Path) -> dict[str, int]:
    """Load the CSV store into SQLite (INSERT OR REPLACE: the CSVs are authoritative)."""
    index = history_dir / "series_index.csv"
    n_rows = n_series = 0
    if index.exists():
        idx = pd.read_csv(index, dtype=str)
        for key, fname in zip(idx["series_key"], idx["file"]):
            path = history_dir / "series" / fname
            if not path.exists():
                log.warning(f"store index lists missing file {path}")
                continue
            df = pd.read_csv(path, dtype={"obs_date": str, "vintage_date": str, "retrieved_at": str,
                                          "published_at": str, "status": str, "meta": str}, keep_default_na=False,
                             na_values={"value": [""]})
            df = df[df["value"].notna()]
            rows = [(key, r.obs_date, float(r.value), r.vintage_date, r.retrieved_at, r.published_at or None,
                     int(r.is_backfill or 0), r.status or "ok", r.meta or None) for r in df.itertuples(index=False)]
            with db.tx() as c:
                c.executemany("INSERT OR REPLACE INTO observations(series_key, obs_date, value, vintage_date, retrieved_at, "
                              "published_at, is_backfill, status, meta) VALUES (?,?,?,?,?,?,?,?,?)", rows)
            n_rows += len(rows)
            n_series += 1
    mpath = history_dir / "prediction_markets.csv"
    if mpath.exists():
        mdf = pd.read_csv(mpath, dtype=str, keep_default_na=False)
        with db.tx() as c:
            c.executemany(f"INSERT OR REPLACE INTO prediction_markets({','.join(MARKET_COLS)}) VALUES ({','.join('?' * len(MARKET_COLS))})",
                          [tuple((v or None) for v in r) for r in mdf[MARKET_COLS].itertuples(index=False)])
    rpath = history_dir / "runs.csv"
    if rpath.exists():
        rdf = pd.read_csv(rpath, dtype=str, keep_default_na=False)
        with db.tx() as c:
            c.executemany(f"INSERT OR IGNORE INTO runs({','.join(RUN_COLS)}) VALUES ({','.join('?' * len(RUN_COLS))})",
                          [tuple((v or None) for v in r) for r in rdf[RUN_COLS].itertuples(index=False)])
    if n_series:
        log.info(f"imported store: {n_series} series, {n_rows} rows")
    return {"series": n_series, "rows": n_rows}
