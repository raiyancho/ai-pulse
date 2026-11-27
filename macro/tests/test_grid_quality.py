"""Missing data, staleness, publication lags, color rules and data-quality classification."""

from datetime import date

import pandas as pd
import pytest

from market_heatmap.coloring import ColorRule, build_rule
from market_heatmap.database import Database
from market_heatmap.grid import NA, OK, STALE, select_cells
from market_heatmap.indicators import IndicatorSeries, compute_all
from market_heatmap.quality import build_quality_report


def _series(ind, values: dict, lag=0):
    s = pd.Series(list(values.values()), index=pd.to_datetime(list(values.keys())), dtype=float)
    return IndicatorSeries(ind, s, lag)


def test_missing_data_is_na_not_zero(cfg):
    ind = cfg.indicator("ust10y")
    cells = select_cells(_series(ind, {}), [date(2026, 10, 16)], 4, 14)
    assert cells[0].status == NA and cells[0].value is None


def test_stale_and_max_age(cfg):
    ind = cfg.indicator("ust10y")
    s = _series(ind, {"2026-10-01": 4.0, "2026-10-09": 4.1})
    cols = [date(2026, 10, 30), date(2026, 10, 16), date(2026, 10, 12), date(2026, 9, 30)]
    c = select_cells(s, cols, stale_after=4, max_age=14, mark_carried=True)
    assert c[0].status == NA and c[0].obs_date == date(2026, 10, 9)  # 21 days old > max_age
    assert c[1].status == STALE and c[1].value == 4.1  # 7 days old
    assert c[2].status == OK and c[2].carried  # Columbus Day: prior observation, flagged as carried
    assert c[3].status == NA  # before first observation


def test_publication_lag_hides_unreleased_values(cfg):
    ind = cfg.indicator("crude_stocks")
    s = _series(ind, {"2026-10-02": 424.1, "2026-10-09": 415.6}, lag=5)  # week ending Fri, released Wed
    c = select_cells(s, [date(2026, 10, 13), date(2026, 10, 14)], 13, 35)
    assert c[0].value == 424.1  # Tuesday: 10/09 data not yet published
    assert c[1].value == 415.6 and c[1].obs_date == date(2026, 10, 9)


def test_color_rule_direction_and_clipping(cfg):
    rule = ColorRule("fixed", -3, 0, 3, "#F8696B", "#FFFFFF", "#63BE7B")
    assert rule.score(-10) == -1 and rule.score(0) == 0 and rule.score(1.5) == 0.5
    assert rule.color(0) == "#FFFFFF" and rule.color(99) == "#63BE7B"
    down = build_rule({"direction": "down_good", "scale": "fixed", "thresholds": [0, 1, 2]}, pd.Series(dtype=float),
                      [0.5], pd.Timestamp("2026-10-16"), cfg.settings)
    assert down.high_color == cfg.settings["colors"]["palette"]["bad"]  # high = red for down_good rows


def test_history_scale_falls_back_to_window(cfg):
    rule = build_rule({"direction": "up_good", "scale": "history"}, pd.Series([1.0, 2.0], index=pd.to_datetime(
        ["2026-10-15", "2026-10-16"])), [1.0, 2.0, 3.0], pd.Timestamp("2026-10-16"), cfg.settings)
    assert rule.scale == "window" and (rule.lo, rule.mid, rule.hi) == (1.0, 2.0, 3.0)


def test_quality_classification(cfg, tmp_path):
    db = Database(tmp_path / "q.db")
    db.register_series(cfg.series.values())
    asof = date(2026, 10, 16)
    frame = lambda rows: pd.DataFrame(rows, columns=["obs_date", "value"])  # noqa: E731
    db.upsert_observations("fred:DGS10", frame([(date(2026, 10, 15), 5.1)]), today=asof)
    db.upsert_observations("fred:DGS2", frame([(date(2026, 9, 1), 4.0)]), today=asof)
    db.log_fetch("r1", "eia:RWTC", "eia", "2026-10-16T22:00:00", "failed", error="HTTP 503")
    series = compute_all(cfg, db, persist=False)
    q = build_quality_report(cfg, db, series, asof).set_index("indicator_id")
    assert q.loc["ust10y", "status"] == "OK"
    assert q.loc["ust2y", "status"] == "STALE" and q.loc["ust2y", "staleness_days"] == 45
    assert q.loc["wti_spot", "status"] == "FAILED" and "HTTP 503" in q.loc["wti_spot", "failure_reason"]
    assert q.loc["h100_rental", "status"] == "NO_DATA"
    assert q.loc["cnn_fear_greed", "status"] == "UNAVAILABLE" and q.loc["cnn_fear_greed", "failure_reason"]
    assert q.loc["spx_fwd_pe", "status"] == "NO_DATA"  # available source, nothing stored in this test db
    assert set(q["classification"]) <= {"EXACT_OR_CLOSE", "PROXY", "UNAVAILABLE"}
    assert (q.loc[q.status == "UNAVAILABLE", "latest_value"].isna()).all()


@pytest.mark.parametrize("ind_id", ["spx_dd_ath", "ig_oas", "pm_kalshi_house_dem_2026"])
def test_every_indicator_has_format_and_method(cfg, ind_id):
    ind = cfg.indicator(ind_id)
    assert ind.fmt and ind.method and ind.unit
