"""Post-run validation of the database and generated outputs."""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from .config import Config
from .database import Database

def validate_outputs(cfg: Config, db: Database) -> tuple[bool, list[str]]:
    msgs: list[str] = []
    ok = True
    out = cfg.path("output_dir")

    def fail(m: str):
        nonlocal ok
        ok = False
        msgs.append("FAIL " + m)

    # database integrity
    dups = db.duplicate_count()
    (fail if dups else msgs.append)(f"duplicate observation keys: {dups}" if dups else "PASS no duplicate observation keys")
    n_obs = db.conn.execute("SELECT COUNT(*) FROM observations").fetchone()[0]
    if n_obs == 0:
        fail("database has no observations")
    else:
        msgs.append(f"PASS database holds {n_obs:,} observations")

    # PNGs
    for kind in ("daily", "weekly"):
        p = out / f"market_heatmap_{kind}.png"
        if not p.exists() or p.stat().st_size < 50_000:
            fail(f"{p.name} missing or too small")
            continue
        try:
            import matplotlib.image as mpimg

            img = mpimg.imread(p)
            if img.shape[0] < 1000 or img.shape[1] < 1000:
                fail(f"{p.name} unexpectedly small: {img.shape}")
            else:
                msgs.append(f"PASS {p.name} {img.shape[1]}x{img.shape[0]} px")
        except Exception as exc:
            fail(f"{p.name} unreadable: {exc}")

    # HTML dashboard
    hp = out / "market_heatmap.html"
    if not hp.exists():
        fail("market_heatmap.html missing")
    else:
        text = hp.read_text(encoding="utf-8")
        n_tables = text.count('<table class="hm">')
        if n_tables == 2 and 'id="qt"' in text and 'id="p-sources"' in text and text.rstrip().endswith("</html>"):
            msgs.append(f"PASS market_heatmap.html ({hp.stat().st_size // 1024} KB, daily/weekly/quality/sources tabs)")
        else:
            fail(f"market_heatmap.html incomplete ({n_tables} heatmap tables)")

    # JSON export (AI Pulse's Macro tab)
    jp = out / "market_heatmap.json"
    try:
        import json

        doc = json.loads(jp.read_text(encoding="utf-8"))
        n_ind = len(doc["indicators"])
        aligned = all(len(r["status"]) == len(doc[k]["columns"]) == len(r["text"]) == len(r["score"]) == len(r["age"])
                      for k in ("daily", "weekly") for r in doc[k]["rows"])
        if n_ind and aligned and len(doc["daily"]["rows"]) == len(doc["weekly"]["rows"]) == n_ind:
            msgs.append(f"PASS market_heatmap.json ({jp.stat().st_size // 1024} KB, {n_ind} rows, "
                        f"{len(doc['daily']['columns'])} daily / {len(doc['weekly']['columns'])} weekly columns)")
        else:
            fail(f"market_heatmap.json inconsistent ({n_ind} indicators; cells aligned with columns: {aligned})")
    except Exception as exc:
        fail(f"market_heatmap.json missing or unreadable: {exc}")

    # Excel snapshot (optional output)
    xp = out / "market_heatmap.xlsx"
    if cfg.settings.get("display", {}).get("excel_snapshot", True):
        try:
            from openpyxl import load_workbook

            wb = load_workbook(xp, read_only=True)
            sheets = wb.sheetnames
            wb.close()
            if sheets[:2] == ["Daily", "Weekly"]:
                msgs.append(f"PASS market_heatmap.xlsx ({xp.stat().st_size // 1024} KB, {', '.join(sheets)})")
            else:
                fail(f"market_heatmap.xlsx has unexpected sheets {sheets}")
        except Exception as exc:
            fail(f"market_heatmap.xlsx missing or unreadable: {exc}")

    # quality report
    qp = out / "data_quality_report.csv"
    if not qp.exists():
        fail("data_quality_report.csv missing")
    else:
        q = pd.read_csv(qp)
        good = int(q["status"].isin(["OK", "STALE"]).sum())
        need = cfg.settings.get("validation", {}).get("min_ok_indicators", 20)
        line = f"{good} indicators OK/STALE (minimum {need}); status counts {q['status'].value_counts().to_dict()}"
        (msgs.append if good >= need else fail)(("PASS " if good >= need else "") + line)
    return ok, msgs
