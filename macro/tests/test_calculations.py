"""Unit conversions, drawdowns, moving averages, breadth, ranges, volatility,
correlations, percentiles - including no-look-ahead properties."""

import numpy as np
import pandas as pd
import pytest
from conftest import bdays, random_walk

from market_heatmap.calculations import correlations as corr
from market_heatmap.calculations import statistics as stats
from market_heatmap.calculations import technicals as tech
from market_heatmap.calculations.transforms import apply_transform
from market_heatmap.formatting import fmt_value


# ----------------------------------------------------------------- units
def test_oas_percent_to_bp():
    oas = pd.Series([3.23, 3.30], index=pd.to_datetime(["2026-10-14", "2026-10-15"]))
    bp = apply_transform("level", {"x": oas}, {"scale": 100})
    assert bp.tolist() == pytest.approx([323.0, 330.0])


def test_spread_in_bp_and_weekly_change():
    idx = pd.to_datetime(["2026-10-02", "2026-10-09"])
    y10, y2 = pd.Series([5.24, 5.10], index=idx), pd.Series([4.80, 4.77], index=idx)
    s = apply_transform("spread", {"a": y10, "b": y2}, {"scale": 100})
    assert s.tolist() == pytest.approx([44.0, 33.0])
    ch = apply_transform("change", {"x": y10}, {"days": 7, "scale": 100})
    assert ch.iloc[-1] == pytest.approx(-14.0)


def test_thousand_barrels_to_million():
    s = pd.Series([415577.0], index=pd.to_datetime(["2026-10-09"]))
    assert apply_transform("level", {"x": s}, {"scale": 0.001}).iloc[0] == pytest.approx(415.577)


def test_probability_dollars_to_percent():
    s = pd.Series([0.902], index=pd.to_datetime(["2026-10-16"]))
    assert apply_transform("level", {"x": s}, {"scale": 100}).iloc[0] == pytest.approx(90.2)


def test_formats_never_confuse_percent_and_bp():
    assert fmt_value(5.1, "pct2") == "5.10%"
    assert fmt_value(323, "bp0") == "323"
    assert fmt_value(-2.04, "pct1") == "−2.0%"
    assert fmt_value(1.24, "chg_pct1") == "+1.2%"
    assert fmt_value(None, "pct1") == "N/A"
    assert fmt_value(float("nan"), "bp0") == "N/A"
    assert fmt_value(5.1, "pct1") == "5.1%"  # stored percent units are never multiplied by 100


# ------------------------------------------------------------ technicals
def test_drawdown_from_ath():
    s = pd.Series([100, 110, 99, 121, 108.9], index=bdays("2026-01-05", "2026-01-09"), dtype=float)
    dd = tech.drawdown_from_ath(s)
    assert dd.tolist() == pytest.approx([0, 0, -10, 0, -10])


def test_drawdown_window_forgets_old_peak():
    idx = pd.date_range("2025-01-01", periods=500, freq="D")
    s = pd.Series(100.0, index=idx)
    s.iloc[10] = 200.0  # old peak, > 365 days before the end
    dd = tech.drawdown_window(s, 365)
    assert dd.index[0] == pd.Timestamp("2025-12-31")  # no value until a full 365-day window exists
    assert dd.loc["2026-01-05"] == pytest.approx(-50.0)  # peak (2025-01-11) still inside the window
    assert dd.iloc[-1] == pytest.approx(0.0)  # peak has rolled out of the window


def test_sma_and_breadth():
    idx = bdays("2026-01-01", "2026-03-31")
    up = pd.Series(np.linspace(10, 20, len(idx)), index=idx)
    down = pd.Series(np.linspace(20, 10, len(idx)), index=idx)
    late = up.copy()
    late.iloc[:30] = np.nan  # listed later: excluded until it has a full window
    prices = pd.DataFrame({"UP": up, "DOWN": down, "LATE": late})
    ma = tech.sma(prices["UP"], 10)
    assert ma.iloc[9] == pytest.approx(prices["UP"].iloc[:10].mean())
    assert ma.iloc[:9].isna().all()
    pct, n = tech.pct_above_ma(prices, 10)
    assert pct.iloc[20] == pytest.approx(50.0) and n.iloc[20] == 2
    assert pct.iloc[-1] == pytest.approx(200 / 3) and n.iloc[-1] == 3
    assert np.isnan(pct.iloc[5])  # no ticker has a full window yet


def test_pct_change_is_friday_to_friday_across_holiday():
    # Good Friday 2026-04-03 is an NYSE holiday: the week's last close is Thursday 04-02.
    idx = pd.to_datetime(["2026-03-27", "2026-03-30", "2026-03-31", "2026-04-01", "2026-04-02", "2026-04-06",
                          "2026-04-07", "2026-04-08", "2026-04-09", "2026-04-10"])
    s = pd.Series([100, 101, 102, 103, 104, 105, 106, 107, 108, 110.0], index=idx)
    ch = tech.pct_change_days(s, 7)
    assert "2026-04-02" not in ch.index.strftime("%Y-%m-%d")  # needs a full 7 days of history first
    assert ch.loc["2026-04-09"] == pytest.approx((108 / 104 - 1) * 100)  # Thu: vs Thu 04-02
    assert ch.loc["2026-04-10"] == pytest.approx((110 / 104 - 1) * 100)  # vs Thu 04-02 (holiday Friday)


def test_range_pct_weekly():
    idx = bdays("2026-10-05", "2026-10-16")
    close = pd.Series(100.0, index=idx)
    high = close + 1
    low = close - 1
    high.loc["2026-10-14"] = 105
    low.loc["2026-10-08"] = 90  # previous week: must not leak into the week of 10-12
    r = tech.range_pct(high, low, close, 7)
    assert r.loc["2026-10-16"] == pytest.approx((105 - 99) / 100 * 100)


def test_realized_vol_matches_numpy():
    idx = bdays("2025-01-01", "2026-10-16")
    s = random_walk(idx, vol=0.01, seed=3)
    rv = tech.realized_vol(s, 91)
    last = s[s.index > s.index[-1] - pd.Timedelta(days=91)]
    window_rets = np.log(s / s.shift(1)).loc[last.index]
    assert rv.iloc[-1] == pytest.approx(window_rets.std() * np.sqrt(252) * 100, rel=1e-9)


def test_equal_weight_index():
    idx = bdays("2026-01-05", "2026-01-07")
    df = pd.DataFrame({"A": [100, 110, 110], "B": [50, 50, 45.0]}, index=idx)
    ew = tech.equal_weight_index(df)
    assert ew.iloc[1] == pytest.approx(105.0)  # mean of +10% and 0%
    assert ew.iloc[2] == pytest.approx(105.0 * (1 + (0 - 0.10) / 2))


# ---------------------------------------------------------- correlations
def test_corr_weekly_matches_manual_friday_returns():
    idx = bdays("2025-06-02", "2026-10-16")
    a = random_walk(idx, seed=1)
    b = 0.5 * a + random_walk(idx, start=50, seed=2)
    c = corr.corr_weekly(a, b, 13)
    fridays = [d for d in idx if d.weekday() == 4][-14:]
    ra = a.loc[fridays].pct_change().dropna()
    rb = b.loc[fridays].pct_change().dropna()
    assert c.loc[fridays[-1]] == pytest.approx(np.corrcoef(ra, rb)[0, 1], rel=1e-9)
    assert len(ra) == 13


def test_corr_weekly_has_no_lookahead():
    idx = bdays("2025-06-02", "2026-10-16")
    a, b = random_walk(idx, seed=4), random_walk(idx, seed=5)
    base = corr.corr_weekly(a, b, 13)
    a2 = a.copy()
    a2.loc["2026-09-01":] *= np.linspace(1, 3, len(a2.loc["2026-09-01":]))  # change only the future
    alt = corr.corr_weekly(a2, b, 13)
    past = base.index < "2026-09-01"
    pd.testing.assert_series_equal(base[past], alt[past])


def test_relative_return_pp():
    idx = pd.to_datetime(["2026-07-17", "2026-10-16"])
    a, b = pd.Series([100, 110.0], index=idx), pd.Series([100, 104.0], index=idx)
    r = corr.relative_return(a, b, 91)
    assert r.iloc[-1] == pytest.approx(6.0)


# ------------------------------------------------------------ statistics
def test_trailing_percentile_manual():
    idx = pd.date_range("2026-01-01", periods=5, freq="D")
    s = pd.Series([1, 2, 3, 4, 5.0], index=idx)
    p = stats.trailing_percentile(s, years=1, min_obs=1)
    assert p.iloc[-1] == pytest.approx((4 + 0.5) / 5 * 100)
    assert p.iloc[0] == pytest.approx(50.0)


def test_trailing_percentile_no_lookahead():
    idx = pd.date_range("2024-01-01", periods=800, freq="D")
    s = random_walk(idx, seed=7)
    p1 = stats.trailing_percentile(s, years=1)
    s2 = s.copy()
    s2.iloc[-100:] = 1e9
    p2 = stats.trailing_percentile(s2, years=1)
    pd.testing.assert_series_equal(p1.iloc[:-100], p2.iloc[:-100])


def test_history_thresholds_and_implausible_changes():
    idx = pd.date_range("2024-01-01", periods=600, freq="D")
    s = random_walk(idx, seed=8)
    lo, mid, hi = stats.history_thresholds(s, idx[-1], years=5)
    assert lo < mid < hi
    assert stats.history_thresholds(s.iloc[:10], idx[9], years=5) is None
    spiky = s.copy()
    spiky.iloc[-1] = spiky.iloc[-2] * 3
    assert bool(stats.implausible_changes(spiky).iloc[-1])
    assert not stats.implausible_changes(s).iloc[-50:].any()


def test_ratio_and_rolling_mean_transforms():
    idx = pd.to_datetime(["2026-10-13", "2026-10-14", "2026-10-15", "2026-10-16"])
    vix = pd.Series([20.0, 22.0, 18.0, 24.0], index=idx)
    vix3m = pd.Series([20.0, 20.0, 20.0], index=idx[:3])  # last value missing -> as-of previous
    r = apply_transform("ratio", {"a": vix, "b": vix3m}, {})
    assert r.tolist() == pytest.approx([1.0, 1.1, 0.9, 1.2])
    cu_au = apply_transform("ratio", {"a": pd.Series([6.5], index=idx[:1]), "b": pd.Series([4160.0], index=idx[:1])},
                            {"scale": 1000})
    assert cu_au.iloc[0] == pytest.approx(6.5 / 4160 * 1000)
    daily = pd.Series(range(1, 11), index=pd.date_range("2026-10-01", periods=10, freq="D"), dtype=float)
    m = apply_transform("rolling_mean", {"x": daily}, {"days": 7})
    assert m.index[0] == pd.Timestamp("2026-10-07")  # needs a full 7-day window
    assert m.loc["2026-10-10"] == pytest.approx(sum(range(4, 11)) / 7)  # window (t-7d, t] = Oct 4..10


def test_pct_diff_transform():
    idx = pd.to_datetime(["2026-11-24", "2026-11-25", "2026-11-26"])
    forward = pd.Series([2.70, 2.76], index=idx[1:])
    spot = pd.Series([3.00, 3.10], index=idx[:2])  # no spot on the 26th: the 25th's carries
    d = apply_transform("pct_diff", {"a": forward, "b": spot}, {})
    assert d.tolist() == pytest.approx([(2.70 / 3.10 - 1) * 100, (2.76 / 3.10 - 1) * 100])
