"""Offline end-to-end run with SYNTHETIC fixture providers (clearly labeled, no network):
ingest -> compute -> render PNG + HTML dashboard + quality CSV -> validate -> CSV store persistence.
Also checks that one failing provider does not discard the others' data."""

from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest
from conftest import ny

from market_heatmap.pipeline import Pipeline
from market_heatmap.providers import COMPUTED_KEYS, PROVIDERS
from market_heatmap.providers.base import FetchResult, Provider
from market_heatmap.validate import validate_outputs

NOW = ny(2026, 10, 16, 18, 45)

BASES = {"percent": 4.0, "USD/bbl": 90.0, "thousand bbl": 420000.0, "USD/gal": 4.5, "USD/MMBtu": 3.0, "index": 120.0,
         "probability (0-1)": 0.6, "USD/GPU-hr": 2.0, "USD/M tokens": 5.0}


def synthetic(key: str, sdef, ctx, seed: int) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    if sdef is not None and sdef.frequency == "snapshot":
        return pd.DataFrame({"obs_date": [ctx.today], "value": [BASES.get(sdef.unit, 1.0)]})
    if sdef is not None and sdef.frequency == "weekly":
        idx = pd.date_range(ctx.start, ctx.end, freq="W-FRI")
    else:
        idx = pd.bdate_range(ctx.start, ctx.end)
    base = BASES.get(sdef.unit if sdef else "", 100.0)
    if key.startswith("computed:SPX"):
        vals = np.clip(50 + np.cumsum(rng.normal(0, 2, len(idx))), 1, 99)
    elif sdef is not None and sdef.unit.startswith("probability"):
        vals = np.clip(base + np.cumsum(rng.normal(0, 0.01, len(idx))), 0.01, 0.99)
    elif key == "computed:WTI_M1_M2":
        vals = rng.normal(1, 0.5, len(idx))
    else:
        vals = base * np.exp(np.cumsum(rng.normal(0, 0.01, len(idx))))
    return pd.DataFrame({"obs_date": idx.date, "value": vals})


def make_fake(name: str, fail: bool = False):
    class Fake(Provider):
        def fetch(self, ctx):
            keys = COMPUTED_KEYS.get(name) or [s.key for s in self.cfg.series_for_provider(name)]
            if fail:
                raise ConnectionError("simulated outage")
            out = []
            for i, k in enumerate(keys):
                out.append(FetchResult(k, synthetic(k, self.cfg.series.get(k), ctx, seed=hash(k) % 1000),
                                       source_detail="SYNTHETIC FIXTURE"))
            return out

    Fake.name = name
    return Fake


@pytest.fixture
def fake_providers():
    return {name: make_fake(name) for name in PROVIDERS}


def test_end_to_end_offline(cfg, fake_providers, monkeypatch):
    # make the "market" providers record metadata like the real ones
    p = Pipeline(cfg, now=NOW, providers=fake_providers)
    for m in cfg.markets:
        p.db.upsert_market({"market_key": m.key, "platform": m.platform, "market_id": m.market_id, "question": m.label,
                            "rules": "synthetic", "status": "active"})
    res = p.run("test", full=True, render=False)
    assert res["series_failed"] == 0
    paths = p.render(fixture_mode=True)
    for k in ("daily", "weekly", "quality", "html", "excel", "json"):
        assert paths[k].exists() and paths[k].stat().st_size > 1000

    # HTML dashboard: both grids + quality table, fixture banner, same N/A convention
    page = paths["html"].read_text(encoding="utf-8")
    assert page.count('<table class="hm">') == 2 and 'id="qt"' in page and 'id="p-sources"' in page
    assert "Resolution rules" in page and "eia:RWTC" in page  # sources tab: markets + raw series
    assert "FIXTURE DATA - NOT LIVE" in page and ">N/A<" in page
    assert "RATES &amp; CREDIT" not in page and "Rates &amp; Credit" in page  # escaped section names

    # PNG renders and is a sensible size
    import matplotlib.image as mpimg

    img = mpimg.imread(paths["daily"])
    assert img.shape[0] > 1500 and img.shape[1] > 1500

    # Excel snapshot: real numbers with native formats and the dashboard's fills; frozen panes
    from openpyxl import load_workbook

    assert 'href="market_heatmap.xlsx" download' in page
    wb = load_workbook(paths["excel"])
    assert wb.sheetnames == ["Daily", "Weekly", "Data Quality"]
    ws = wb["Daily"]
    assert ws["A1"].value.endswith("(FIXTURE DATA - NOT LIVE)") and ws.freeze_panes == "C5"
    nums = [c for row in ws.iter_rows(min_row=5, min_col=3) for c in row if isinstance(c.value, float)]
    assert len(nums) > 1000
    assert any(c.number_format.endswith("%") and abs(c.value) < 2 for c in nums)  # percent rows stored as fractions
    assert any(c.fill.fgColor.rgb not in ("00000000", None) for c in nums)
    assert "N/A" in [c.value for row in ws.iter_rows(min_row=5, min_col=3) for c in row]

    # quality report and validation
    q = pd.read_csv(paths["quality"])
    assert {"status", "flags", "observation_date", "retrieval_date", "classification", "failure_reason"} <= set(q.columns)
    assert (q["status"] == "OK").sum() >= 55
    ok, msgs = validate_outputs(cfg, p.db)
    assert ok, msgs

    # durable store written and reloadable into a fresh database
    p.export()
    hist = cfg.path("history_dir")
    assert (hist / "series_index.csv").exists()
    p2 = Pipeline(cfg, now=NOW, providers={}, db=None)
    assert p2.db.conn.execute("SELECT COUNT(*) FROM observations").fetchone()[0] > 0  # same db file
    from market_heatmap.database import Database
    from market_heatmap.store import import_store

    fresh = Database(cfg.root / "fresh.db")
    import_store(fresh, hist)
    assert fresh.conn.execute("SELECT COUNT(*) FROM observations").fetchone()[0] == \
        p.db.conn.execute("SELECT COUNT(*) FROM observations").fetchone()[0]


def test_one_provider_failure_keeps_other_data(cfg, fake_providers):
    providers = dict(fake_providers)
    providers["fred"] = make_fake("fred", fail=True)
    p = Pipeline(cfg, now=NOW, providers=providers)
    summary = p.ingest(full=True)
    assert all(k.startswith("fred:") for k in summary.failed)
    assert len(summary.failed) == len(cfg.series_for_provider("fred"))
    assert len(p.db.get_series("eia:RWTC")) > 100  # other providers still stored
    assert p.db.last_fetch("fred:DGS10")["status"] == "failed"
    assert "simulated outage" in p.db.last_fetch("fred:DGS10")["error"]


def test_bounds_validation_rejects_implausible_values(cfg):
    class Bad(Provider):
        name = "fred"

        def fetch(self, ctx):
            return [FetchResult("fred:DGS10", pd.DataFrame({"obs_date": [date(2026, 10, 14), date(2026, 10, 15)],
                                                            "value": [5.1, 510.0]}))]

    p = Pipeline(cfg, now=NOW, providers={"fred": Bad})
    p.ingest()
    s = p.db.get_series("fred:DGS10")
    assert s.tolist() == [5.1]  # 510 (bp-vs-percent style error) rejected, not stored
    assert p.db.last_fetch("fred:DGS10")["rows_rejected"] == 1


def test_no_future_or_partial_bars(cfg):
    class Future(Provider):
        name = "fred"

        def fetch(self, ctx):
            return [FetchResult("fred:DGS10", pd.DataFrame({"obs_date": [ctx.today, ctx.today + timedelta(days=2)],
                                                            "value": [5.0, 5.2]}))]

    p = Pipeline(cfg, now=NOW, providers={"fred": Future})
    p.ingest()
    assert p.db.last_obs_date("fred:DGS10") == date(2026, 10, 16)


def test_dashboard_escapes_untrusted_text(cfg, tmp_path):
    from market_heatmap.grid import Cell, Grid, Row
    from market_heatmap.rendering.html import write_dashboard

    ind = cfg.indicator("vix")
    ind.label = '<script>alert(1)</script> VIX'
    grid = Grid("daily", [date(2026, 10, 16)], [Row(ind, [Cell(20.0, date(2026, 10, 16), "ok", "#FFFFFF")], None,
                                                     note='"><img src=x onerror=alert(2)>')])
    q = pd.DataFrame([{"indicator_id": "vix", "section": "Equities", "label": "<b>x</b>", "classification": "EXACT_OR_CLOSE",
                       "status": "OK", "flags": "", "latest_value": 20.0, "unit": "index", "observation_date": "2026-10-16",
                       "staleness_days": 0, "provider": "<i>p</i>", "source_series": "s", "failure_reason": ""}])
    from datetime import datetime

    out = write_dashboard(tmp_path / "d.html", grid, grid, q, notes=["<u>n</u>"], generated_at=datetime(2026, 10, 16),
                          palette=cfg.settings["colors"]["palette"], color_mode="directional")
    text = out.read_text()
    assert "<script>alert(1)" not in text and "&lt;script&gt;alert(1)" in text
    assert "<img src=x" not in text and "<b>x</b>" not in text and "<u>n</u>" not in text


def test_json_export_cells_redraw_the_same_colors(cfg, tmp_path):
    import json
    from datetime import datetime

    from market_heatmap.coloring import ColorRule, blend
    from market_heatmap.grid import Cell, Grid, Row
    from market_heatmap.rendering.json_export import write_json

    ind = cfg.indicator("vix")
    rule = ColorRule("fixed", 10.0, 20.0, 30.0, "#63BE7B", "#FFFFFF", "#F8696B")
    cols = [date(2026, 10, 13), date(2026, 10, 14), date(2026, 10, 15), date(2026, 10, 16)]
    cells = [Cell(None, None, "na"), Cell(17.3, date(2026, 10, 14), "ok"), Cell(25.0, date(2026, 10, 9), "stale"),
             Cell(41.0, date(2026, 10, 15), "ok", carried=True)]
    for c in cells:
        c.color = rule.color(c.value) if c.value is not None else None
    grid = Grid("daily", cols, [Row(ind, cells, rule)])
    q = pd.DataFrame([{"indicator_id": "vix", "section": ind.section, "label": ind.label, "status": "OK",
                       "latest_value": float("nan"), "provider": "Yahoo Finance", "source_series": "^VIX"}])
    out = write_json(tmp_path / "d.json", grid, grid, q, notes=["n"], generated_at=datetime(2026, 10, 16, 18, 45),
                     palette=cfg.settings["colors"]["palette"], color_mode="directional", latest_on="right",
                     sections=cfg.sections)
    doc = json.loads(out.read_text(encoding="utf-8"))
    row = doc["daily"]["rows"][0]
    assert row["status"] == "nosc" and row["text"][0] is None and row["age"] == [None, 0, 6, 1]
    assert row["score"][3] == 1.0  # clipped at the high anchor
    for c, s in zip(cells, row["score"]):
        if c.color:  # the exported score redraws the dashboard's exact color
            assert blend(row["rule"]["midColor"], row["rule"]["high" if s > 0 else "low"], abs(s)) == c.color
    assert doc["indicators"][0]["provider"] == "Yahoo Finance" and doc["sections"] == [ind.section]
    assert doc["quality"][0]["latest_value"] is None  # NaN never reaches the JSON


def test_every_row_says_why_it_matters(cfg, tmp_path):
    # config `why:` (indicators.yaml, markets.yaml) reaches the JSON export that AI Pulse's Documentation tab reads
    import json
    from datetime import datetime

    from market_heatmap.grid import Grid, Row
    from market_heatmap.rendering.json_export import write_json

    missing = [i.id for i in cfg.indicators if len(i.extra.get("why") or "") < 40]
    assert not missing, f"rows without a why: {missing}"
    grid = Grid("daily", [], [Row(i, [], None) for i in cfg.indicators])
    out = write_json(tmp_path / "w.json", grid, grid, pd.DataFrame(columns=["indicator_id"]), notes=[],
                     generated_at=datetime(2026, 10, 16), palette=cfg.settings["colors"]["palette"],
                     color_mode="directional", latest_on="right", sections=cfg.sections)
    doc = json.loads(out.read_text(encoding="utf-8"))
    assert all(i["why"] for i in doc["indicators"]) and len(doc["indicators"]) == len(cfg.indicators)


def test_json_export_carries_each_chips_compute_curve(cfg, tmp_path):
    # AI Pulse's Compute curve view: the latest stored curve per chip, beside the chip's latest Ornn index
    import json
    from datetime import datetime

    from market_heatmap.database import Database
    from market_heatmap.grid import Grid
    from market_heatmap.providers.compute_curve import export_curves
    from market_heatmap.rendering.json_export import write_json

    db = Database(":memory:")
    db.register_series(cfg.series.values())
    meta = {"target": "2027-11-26", "between": ["2027-09", "2027-12"], "weight": 0.78, "source": "live",
            "curve": {"2027-12": 2.71, "2026-12": 3.05}, "likely_range": {"2026-12": [2.84, 3.28], "2027-12": [2.3, 3.1]}}
    db.upsert_observations("polymarket_compute:H100_12M", pd.DataFrame({
        "obs_date": [date(2026, 11, 25), date(2026, 11, 26)], "value": [2.75, 2.73],
        "meta": [{"curve": {"2026-12": 9.0}, "source": "CLOB price history"}, meta]}), policy="overwrite")
    db.upsert_observations("ornn:H100_SXM", pd.DataFrame({"obs_date": [date(2026, 11, 24), date(2026, 11, 25)],
                                                         "value": [3.16, 3.10]}))
    curves = export_curves(cfg, db)
    assert [c["chip"] for c in curves] == ["H100"]  # the other chips have nothing stored
    c = curves[0]
    assert (c["date"], c["source"], c["target"]) == ("2026-11-26", "live", "2027-11-26") and c["horizon"] == 2.73
    assert (c["spot"], c["spotDate"], c["spotSeries"]) == (3.10, "2026-11-25", "ornn:H100_SXM")
    assert c["months"] == [{"month": "2026-12", "pirp": 3.05, "p25": 2.84, "p75": 3.28},
                           {"month": "2027-12", "pirp": 2.71, "p25": 2.3, "p75": 3.1}]
    grid = Grid("daily", [], [])
    out = write_json(tmp_path / "c.json", grid, grid, pd.DataFrame(columns=["indicator_id"]), notes=[],
                     generated_at=datetime(2026, 11, 26), palette=cfg.settings["colors"]["palette"],
                     color_mode="directional", latest_on="right", sections=cfg.sections, curves=curves)
    assert json.loads(out.read_text(encoding="utf-8"))["curves"] == curves
    out = write_json(tmp_path / "e.json", grid, grid, pd.DataFrame(columns=["indicator_id"]), notes=[],
                     generated_at=datetime(2026, 11, 26), palette=cfg.settings["colors"]["palette"],
                     color_mode="directional", latest_on="right", sections=cfg.sections)
    assert json.loads(out.read_text(encoding="utf-8"))["curves"] == []
