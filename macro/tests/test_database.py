"""Persistence: idempotency, revision vintages, overwrite/settle policies, CSV store round trip."""

from datetime import date

import pandas as pd

from market_heatmap.database import Database
from market_heatmap.store import export_store, import_store


def frame(rows):
    return pd.DataFrame(rows, columns=["obs_date", "value"])


def test_idempotent_ingest(tmp_path):
    db = Database(tmp_path / "t.db")
    f = frame([(date(2026, 10, 1), 1.0), (date(2026, 10, 2), 2.0)])
    c1 = db.upsert_observations("s", f, today=date(2026, 10, 3))
    c2 = db.upsert_observations("s", f, today=date(2026, 10, 4))
    assert c1["inserted"] == 2 and c2["inserted"] == 0 and c2["unchanged"] == 2
    assert db.conn.execute("SELECT COUNT(*) FROM observations").fetchone()[0] == 2
    assert db.duplicate_count() == 0


def test_track_policy_keeps_original_vintage(tmp_path):
    db = Database(tmp_path / "t.db")
    db.upsert_observations("s", frame([(date(2026, 10, 1), 1.0)]), today=date(2026, 10, 2))
    c = db.upsert_observations("s", frame([(date(2026, 10, 1), 1.5)]), today=date(2026, 10, 9))
    assert c["revised"] == 1
    detail = db.get_series_detail("s")
    assert detail["value"].tolist() == [1.0, 1.5]
    assert detail["status"].tolist() == ["ok", "revised"]
    assert db.get_series("s").iloc[0] == 1.5  # latest vintage by default
    assert db.get_series("s", as_of_vintage="2026-10-05").iloc[0] == 1.0  # point-in-time view


def test_same_day_rerun_updates_instead_of_new_vintage(tmp_path):
    db = Database(tmp_path / "t.db")
    db.upsert_observations("s", frame([(date(2026, 10, 1), 1.0)]), today=date(2026, 10, 2))
    db.upsert_observations("s", frame([(date(2026, 10, 1), 1.1)]), today=date(2026, 10, 2))
    assert len(db.get_series_detail("s")) == 1


def test_overwrite_and_settle_policies(tmp_path):
    db = Database(tmp_path / "t.db")
    db.upsert_observations("y", frame([(date(2026, 10, 1), 10.0)]), policy="overwrite", today=date(2026, 10, 1))
    db.upsert_observations("y", frame([(date(2026, 10, 1), 9.8)]), policy="overwrite", today=date(2026, 10, 9))
    d = db.get_series_detail("y")
    assert len(d) == 1 and d["value"].iloc[0] == 9.8
    c = db.upsert_observations("y", frame([(date(2026, 10, 1), 9.8000003)]), policy="overwrite", today=date(2026, 10, 10))
    assert c["unchanged"] == 1  # float noise from re-computed adjusted closes is ignored
    assert db.get_series_detail("y")["retrieved_at"].iloc[0] == d["retrieved_at"].iloc[0]
    rows = frame([(date(2026, 9, 1), 50.0), (date(2026, 10, 8), 60.0)])
    db.upsert_observations("b", rows, policy="settle", today=date(2026, 10, 9))
    c = db.upsert_observations("b", frame([(date(2026, 9, 1), 51.0), (date(2026, 10, 8), 61.0)]), policy="settle",
                               today=date(2026, 10, 9), settle_days=5)
    assert c["frozen"] == 1 and c["updated"] == 1
    assert db.get_series("b").tolist() == [50.0, 61.0]


def test_nan_values_are_not_stored(tmp_path):
    db = Database(tmp_path / "t.db")
    c = db.upsert_observations("s", frame([(date(2026, 10, 1), float("nan")), (date(2026, 10, 2), 1.0)]))
    assert c["skipped_nan"] == 1 and len(db.get_series("s")) == 1


def test_csv_store_round_trip(tmp_path):
    db = Database(tmp_path / "a.db")
    db.upsert_observations("fred:DGS10", frame([(date(2026, 10, 1), 4.1), (date(2026, 10, 2), 4.2)]), today=date(2026, 10, 3))
    db.upsert_observations("fred:DGS10", frame([(date(2026, 10, 1), 4.15)]), today=date(2026, 10, 5))
    db.upsert_market({"market_key": "m", "platform": "kalshi", "market_id": "X", "question": "Q?", "rules": "R",
                      "status": "active", "meta": {"a": 1}})
    hist = tmp_path / "history"
    first = export_store(db, hist)
    assert first["files_changed"] > 0
    assert export_store(db, hist)["files_changed"] == 0  # deterministic: no diff on re-export
    db2 = Database(tmp_path / "b.db")
    import_store(db2, hist)
    pd.testing.assert_frame_equal(db.get_series_detail("fred:DGS10").drop(columns=["meta", "published_at"]),
                                  db2.get_series_detail("fred:DGS10").drop(columns=["meta", "published_at"]))
    assert db2.get_market("m")["question"] == "Q?"
    import_store(db2, hist)  # importing twice is harmless
    assert db2.duplicate_count() == 0
    assert len(db2.get_series_detail("fred:DGS10")) == 3
