"""API response parsing against saved fixtures (no network)."""

import json
from datetime import date, datetime

import pandas as pd
import pytest

from market_heatmap.calendar import NY
from market_heatmap.providers.breadth import parse_spy_holdings
from market_heatmap.providers.clevelandfed import _label_to_date, parse_nowcast_charts
from market_heatmap.providers.eia import parse_eia_v2, parse_eia_xls
from market_heatmap.providers.fred import parse_fred_csv, parse_fred_json
from market_heatmap.providers.kalshi import market_record as kalshi_record
from market_heatmap.providers.kalshi import parse_candles
from market_heatmap.providers.nyfed import parse_acm_xls, parse_nyfed_rates
from market_heatmap.providers.polymarket import market_record as poly_record
from market_heatmap.providers.polymarket import outcome_token, parse_history
from market_heatmap.providers.snapshots import daily_captures, openrouter_blended_price, vast_price_stats


def test_fred_csv(fixtures):
    df = parse_fred_csv((fixtures / "fred_dgs10.csv").read_text(), "DGS10")
    assert list(df.columns) == ["obs_date", "value"]
    assert len(df) > 20
    assert df["value"].between(0, 20).all()
    assert isinstance(df["obs_date"].iloc[0], date)


def test_fred_csv_missing_column_raises():
    with pytest.raises(ValueError):
        parse_fred_csv("observation_date,OTHER\n2026-01-02,1.0\n", "DGS10")


def test_fred_json_skips_missing_dot(fixtures):
    df = parse_fred_json(json.loads((fixtures / "fred_api.json").read_text()))
    assert len(df) == 4  # the "." observation (Columbus Day) is dropped, not zero
    assert date(2026, 10, 12) not in set(df["obs_date"])
    assert df["value"].iloc[-1] == pytest.approx(3.23)


def test_eia_v2_json(fixtures):
    df = parse_eia_v2(json.loads((fixtures / "eia_v2.json").read_text()))
    assert len(df) == 2  # null value dropped
    assert df["obs_date"].is_monotonic_increasing
    assert df["value"].iloc[-1] == pytest.approx(101.91)


def test_eia_v2_error_payload():
    with pytest.raises(ValueError):
        parse_eia_v2({"error": {"code": "API_KEY_MISSING"}})


def test_eia_xls_real_file(fixtures):
    df = parse_eia_xls((fixtures / "eia_diesel_weekly.xls").read_bytes())
    assert len(df) > 1000
    assert df["value"].between(0.5, 15).all()
    assert df["obs_date"].iloc[-1] >= date(2026, 10, 1)


def test_eia_xls_synthetic_layout(tmp_path):
    raw = pd.DataFrame([["Back to Contents", "Data 1: X"], ["Sourcekey", "RWTC"], ["Date", "WTI"],
                        [pd.Timestamp("2026-10-13"), 100.5], [pd.Timestamp("2026-10-14"), 101.0]])
    path = tmp_path / "x.xlsx"
    with pd.ExcelWriter(path) as xw:
        pd.DataFrame([["contents"]]).to_excel(xw, sheet_name="Contents", header=False, index=False)
        raw.to_excel(xw, sheet_name="Data 1", header=False, index=False)
    df = parse_eia_xls(path.read_bytes())
    assert df["value"].tolist() == [100.5, 101.0]


def test_acm_parser(tmp_path):
    frame = pd.DataFrame({"DATE": ["13-Oct-2026", "14-Oct-2026", "15-Oct-2026"], "ACMY10": [5.0, 5.1, 5.2],
                          "ACMTP10": [0.85, 0.81, 0.75]})
    path = tmp_path / "acm.xlsx"
    with pd.ExcelWriter(path) as xw:
        frame.iloc[:1].to_excel(xw, sheet_name="ACM Monthly", index=False)
        frame.to_excel(xw, sheet_name="ACM Daily", index=False)
    df = parse_acm_xls(path.read_bytes())
    assert df["obs_date"].tolist() == [date(2026, 10, 13), date(2026, 10, 14), date(2026, 10, 15)]
    assert df["value"].iloc[-1] == pytest.approx(0.75)


def test_nyfed_rates(fixtures):
    payload = json.loads((fixtures / "nyfed_sofr.json").read_text())
    rate = parse_nyfed_rates(payload, "percentRate")
    p99 = parse_nyfed_rates(payload, "percentPercentile99")
    assert len(rate) == len(p99) > 5
    assert (p99["value"].values >= rate["value"].values).all()  # 99th percentile >= median rate
    assert rate["obs_date"].is_monotonic_increasing


def test_clevfed_label_year_inference():
    assert _label_to_date("12/30", 2026, 12) == date(2026, 12, 30)
    assert _label_to_date("01/05", 2026, 12) == date(2027, 1, 5)
    assert _label_to_date("12/31", 2027, 1) == date(2026, 12, 31)
    assert _label_to_date("CPI Sep", 2026, 10) is None


def test_clevfed_nowcast(fixtures):
    charts = json.loads((fixtures / "clevfed_nowcast_year.json").read_text())
    df = parse_nowcast_charts(charts, "CPI Inflation")
    assert len(df) >= 10
    # only nowcasts of the current calendar month are kept
    assert all(m["target_month"] == f"{d.year}-{d.month:02d}" for d, m in zip(df["obs_date"], df["meta"]))
    assert df["value"].between(-5, 20).all()


def test_kalshi(fixtures):
    candles = parse_candles(json.loads((fixtures / "kalshi_candles.json").read_text()))
    assert len(candles) >= 5
    assert candles["value"].between(0, 1).all()
    rec = kalshi_record(json.loads((fixtures / "kalshi_market.json").read_text())["market"], "k", "Yes")
    assert rec["platform"] == "kalshi" and rec["rules"] and rec["status"]


def test_kalshi_candle_without_trade_uses_mid():
    payload = {"candlesticks": [{"end_period_ts": 1792209600, "price": {"close_dollars": None},
                                 "yes_bid": {"close_dollars": "0.40"}, "yes_ask": {"close_dollars": "0.44"}}]}
    df = parse_candles(payload)
    assert df["value"].iloc[0] == pytest.approx(0.42)
    assert df["meta"].iloc[0]["method"] == "mid"


def test_polymarket(fixtures):
    market = json.loads((fixtures / "polymarket_market.json").read_text())
    tok = outcome_token(market, "Yes")
    assert tok == json.loads(market["clobTokenIds"])[0]
    with pytest.raises(ValueError):
        outcome_token(market, "Maybe")
    hist = parse_history(json.loads((fixtures / "polymarket_history.json").read_text()))
    assert hist["obs_date"].is_unique and hist["value"].between(0, 1).all()
    rec = poly_record(market, "p", "Yes")
    assert rec["question"] and rec["rules"] and rec["status"] == "active"


def test_vast_stats(fixtures):
    offers = json.loads((fixtures / "vast_offers.json").read_text())["offers"]
    st = vast_price_stats(offers, {"H100 SXM", "H100 PCIE", "H100 NVL"})
    assert st["n_offers"] >= 3 and st["p25"] <= st["median"] <= st["p75"]
    # per-GPU normalisation
    st2 = vast_price_stats([{"gpu_name": "X", "num_gpus": 8, "dph_total": 16.0, "rentable": True}], {"X"})
    assert st2["median"] == pytest.approx(2.0)


def test_openrouter_blend(fixtures):
    models = json.loads((fixtures / "openrouter_models.json").read_text())["data"]
    p = openrouter_blended_price(models, "anthropic/claude-opus-5.5")
    assert p["blended"] == pytest.approx(0.75 * p["input_per_m"] + 0.25 * p["output_per_m"])
    assert openrouter_blended_price(models, "does/not-exist") is None


def test_spy_holdings(fixtures):
    members, asof, skipped = parse_spy_holdings((fixtures / "spy_holdings.xlsx").read_bytes())
    tickers = [m[0] for m in members]
    assert 495 <= len(tickers) <= 510
    assert "BRK-B" in tickers  # dot converted to Yahoo's dash
    assert all(t.replace("-", "").isalpha() for t in tickers)
    assert asof and "2026" in asof


def test_wayback_daily_captures_pick_last_capture_per_eastern_day():
    cdx = [["timestamp", "original", "statuscode"],
           ["20260922170300", "https://openrouter.ai/api/v1/models", "200"],
           ["20260922193000", "https://openrouter.ai/api/v1/models", "200"],
           ["20260923023000", "https://openrouter.ai/api/v1/models", "200"],   # 22:30 ET on 09-22 -> same ET day
           ["20260923193000", "https://openrouter.ai/api/v1/models?sort=x", "200"],  # different URL: ignored
           ["20260924193000", "https://openrouter.ai/api/v1/models", "404"]]  # failed capture: ignored
    caps = daily_captures(cdx)
    assert caps == {date(2026, 9, 22): "20260923023000"}
    assert daily_captures([]) == {}


# ------------------------------------------------------- Ornn / consensus / SEC
def test_ornn_parsers(fixtures):
    from market_heatmap.providers.ornn import parse_gpu_history, parse_otpi

    g = parse_gpu_history(json.loads((fixtures / "ornn_gpu_history.json").read_text()))
    assert len(g) == 10 and g["obs_date"].is_unique and g["value"].between(0.1, 50).all()
    # 20:00Z settle time maps to the same US/Eastern calendar date
    assert g["obs_date"].iloc[-1] >= date(2026, 10, 16)
    o = parse_otpi(json.loads((fixtures / "ornn_otpi.json").read_text()), "anthropic")
    assert len(o) >= 10 and o["value"].between(0.001, 500).all()
    with pytest.raises(ValueError):
        parse_gpu_history({"success": False, "error": "Not found"})



# ------------------------------------------------------- Polymarket compute curve
def _rung(title, yes):
    return {"groupItemTitle": title, "outcomes": '["Yes", "No"]', "outcomePrices": json.dumps([str(yes), str(1 - yes)])}


def test_compute_curve_matches_polymarket_site(fixtures):
    from market_heatmap.providers.compute_curve import curve

    pts = curve(json.loads((fixtures / "polymarket_compute_h100.json").read_text()))
    assert [f"{p['month']:%Y-%m}" for p in pts] == ["2026-12", "2027-01", "2027-02", "2027-03", "2027-06", "2027-09",
                                                     "2027-12", "2028-12"]
    # What polymarket.com/compute showed for the H100 when the fixture was captured (Nov 26, 2026, 21:54 ET): the PIRP
    # per contract month, and December's "Likely range"
    assert [round(p["pirp"], 2) for p in pts] == [3.05, 3.01, 3.03, 2.88, 2.91, 2.81, 2.71, 2.10]
    assert (round(pts[0]["p25"], 2), round(pts[0]["p75"], 2)) == (2.84, 3.28)


def test_compute_ladder_reads_above_strikes_and_pools_violations():
    from market_heatmap.providers.compute_curve import contract_month, ladder, quantile, trimmed_mean

    ev = {"slug": "h100-average-rental-price-in-march-2027",
          "markets": [_rung("Above $3.20", 0.2), _rung("Above $3.00", 0.6), _rung("Above $3.10", 0.65),
                      _rung("Below $2.00", 0.9), {"groupItemTitle": "Above $4.00", "outcomePrices": None}]}
    lad = ladder(ev)
    assert [k for k, _ in lad] == [3.0, 3.1, 3.2]
    assert [p for _, p in lad] == pytest.approx([0.625, 0.625, 0.2])  # 3.10 can't beat 3.00: pooled
    assert contract_month(ev) == date(2027, 3, 1)
    assert contract_month({"endDate": "2027-01-01T04:59:00Z"}) == date(2026, 12, 1)  # 23:59 ET on Dec 31
    # CDF 0.375 at $3.00 and $3.10 (a plateau: the quantile jumps), 0.8 at $3.20; flat outside the strikes
    assert quantile(lad, 0.2) == 3.0 and quantile(lad, 0.9) == 3.2
    assert quantile(lad, 0.5) == pytest.approx(3.1 + (0.5 - 0.375) / (0.8 - 0.375) * 0.1)
    # mean of the 20th-80th percentiles: $3.00 up to the 37.5th, then $3.10 rising to $3.20 at the 80th
    assert trimmed_mean(lad) == pytest.approx(((0.375 - 0.2) * 3.0 + (0.8 - 0.375) * 3.15) / 0.6)


def test_compute_horizon_interpolates_between_mid_months():
    from market_heatmap.providers.compute_curve import at_horizon

    pts = [{"month": date(2027, 9, 1), "pirp": 2.81}, {"month": date(2027, 12, 1), "pirp": 2.71}]
    value, a, b, w = at_horizon(pts, date(2027, 11, 1))
    # September's average sits 14.5 days into the month, December's 15: Nov 1 is 46.5 of the 91.5 days between
    assert w == pytest.approx(46.5 / 91.5) and value == pytest.approx(2.81 - 0.1 * 46.5 / 91.5)
    assert (a["month"], b["month"]) == (date(2027, 9, 1), date(2027, 12, 1))
    assert at_horizon(pts, date(2027, 12, 20)) is None and at_horizon(pts, date(2027, 9, 1)) is None
    assert at_horizon(pts[:1], date(2027, 9, 15)) is None


def test_compute_provider_snapshot_and_missing_horizon(cfg, fixtures):
    from market_heatmap.database import Database
    from market_heatmap.providers.base import FetchContext
    from market_heatmap.providers.compute_curve import PolymarketComputeProvider

    events = json.loads((fixtures / "polymarket_compute_h100.json").read_text())

    class Http:
        calls = []

        def get_json(self, url, params=None, expect=None):
            self.calls.append(params["series_slug"])
            return events if params["series_slug"] == "h100-average-rental-price" else []

    http = Http()
    today = date(2026, 11, 26)
    res = {r.series_key: r for r in PolymarketComputeProvider(cfg, http, Database(":memory:")).fetch(
        FetchContext(start=today, end=today, today=today, full=False))}
    h100 = res["polymarket_compute:H100_12M"]
    assert h100.ok and h100.frame["obs_date"].tolist() == [today]
    meta = h100.frame["meta"].iloc[0]
    assert meta["target"] == "2027-11-26" and meta["between"] == ["2027-09", "2027-12"]
    assert 2.71 < h100.frame["value"].iloc[0] < 2.81 and meta["curve"]["2027-12"] == pytest.approx(2.71, abs=0.005)
    assert not res["polymarket_compute:B300_12M"].ok and "does not reach" in res["polymarket_compute:B300_12M"].error
    assert sorted(http.calls) == sorted(set(http.calls))  # one request per chip


def _ladder_event(month_slug, strikes):
    return {"id": month_slug, "slug": f"h100-average-rental-price-in-{month_slug}", "seriesSlug": "h100-average-rental-price",
            "markets": [{"groupItemTitle": f"Above ${k:.2f}", "outcomes": '["Yes", "No"]', "outcomePrices": json.dumps([str(p), str(1 - p)]),
                         "clobTokenIds": json.dumps([f"{month_slug}-{k}", f"{month_slug}-{k}-no"])} for k, p in strikes]}


def test_compute_history_curves_use_each_markets_last_price():
    from market_heatmap.providers.compute_curve import history_curves

    events = [_ladder_event("september-2027", [(2.6, .9), (2.8, .5), (3.0, .1)]),
              _ladder_event("december-2027", [(2.5, .9), (2.7, .5), (2.9, .1)])]
    d1, d2, d3 = date(2026, 11, 23), date(2026, 11, 24), date(2026, 11, 25)
    hist = {"september-2027-2.6": {d1: .9}, "september-2027-2.8": {d1: .6, d3: .5}, "september-2027-3.0": {d1: .1},
            "december-2027-2.5": {d2: .9}, "december-2027-2.7": {d2: .5}, "december-2027-2.9": {d2: .1}}
    c = history_curves(events, hist, [d1, d2, d3])
    assert [len(c[d]) for d in (d1, d2, d3)] == [1, 2, 2]  # December's markets started trading on the 24th
    assert c[d2][0]["pirp"] > c[d3][0]["pirp"]  # $2.80 fell from 0.6 to 0.5 on the 25th; the 24th carries the 23rd's 0.6
    assert c[d2][1]["pirp"] == pytest.approx(2.7)  # symmetric ladder around $2.70


def test_compute_history_skips_the_opening_seed():
    from market_heatmap.providers.compute_curve import traded_history

    def at(m, d, hh):
        return int(datetime(2026, m, d, hh, tzinfo=NY).timestamp())

    # opens at 23:00 ET on the 22nd at the 50-cent seed; first trade at 03:00 on the 23rd; a later 0.5 is a real price
    h = traded_history({"history": [{"t": at(11, 22, 23), "p": 0.5}, {"t": at(11, 23, 2), "p": 0.5},
                                     {"t": at(11, 23, 3), "p": 0.61}, {"t": at(11, 24, 10), "p": 0.5}]})
    assert h == {date(2026, 11, 23): 0.61, date(2026, 11, 24): 0.5}
    assert traded_history({"history": [{"t": at(11, 22, 23), "p": 0.5}]}) == {}

def test_compute_provider_backfills_once_then_snapshots(cfg):
    from market_heatmap.database import Database
    from market_heatmap.providers.base import FetchContext
    from market_heatmap.providers.compute_curve import PolymarketComputeProvider

    events = [_ladder_event("september-2027", [(2.6, .9), (2.8, .5), (3.0, .1)]),
              _ladder_event("december-2027", [(2.5, .9), (2.7, .5), (2.9, .1)])]

    def at(d):  # 7 pm ET on day d, as a Unix timestamp
        return int(datetime(d.year, d.month, d.day, 19, tzinfo=NY).timestamp())

    class Http:
        def __init__(self):
            self.calls = []

        def get_json(self, url, params=None, expect=None):
            self.calls.append(url.rsplit("/", 1)[-1])
            if url.endswith("/events"):
                return events if params["series_slug"] == "h100-average-rental-price" else []
            return {"history": [{"t": at(date(2026, 11, 24)), "p": .9 if params["market"].endswith((".6", ".5")) else
                                 .55 if params["market"].endswith((".8", ".7")) else .1}]}

    db, today = Database(":memory:"), date(2026, 11, 26)
    db.register_series(cfg.series.values())
    ctx = FetchContext(start=date(2020, 1, 1), end=today, today=today, full=False)
    http = Http()
    r = next(x for x in PolymarketComputeProvider(cfg, http, db).fetch(ctx) if x.series_key == "polymarket_compute:H100_12M")
    assert r.ok and r.frame["obs_date"].tolist() == [date(2026, 11, 24), today]
    assert [m["source"] for m in r.frame["meta"]] == ["CLOB price history", "live"]
    assert http.calls.count("prices-history") == 6
    db.upsert_observations(r.series_key, r.frame, policy="overwrite", today=today)
    http.calls.clear()
    r = next(x for x in PolymarketComputeProvider(cfg, http, db).fetch(ctx) if x.series_key == "polymarket_compute:H100_12M")
    assert r.frame["obs_date"].tolist() == [today] and "prices-history" not in http.calls

def test_consensus_aggregation_and_ntm_blend():
    from market_heatmap.providers.consensus import aggregate, company_rows, ntm_weight

    assert ntm_weight(date(2026, 12, 31), date(2026, 10, 17)) == pytest.approx(75 / 365.25)
    assert ntm_weight(date(2026, 9, 27), date(2026, 10, 17)) == 0.0  # FY ended, not yet reported
    assert ntm_weight(None, date(2026, 10, 17)) == 0.0
    fye = int(pd.Timestamp("2027-06-30", tz="UTC").timestamp())
    infos = {
        "AAA": {"longName": "A Co", "quoteType": "EQUITY", "marketCap": 1000.0, "currentPrice": 10.0,
                "epsCurrentYear": 0.5, "forwardEps": 0.6, "nextFiscalYearEnd": fye},
        # two share classes of one company report the same company-level market cap: counted once
        "BBB": {"longName": "B Co", "quoteType": "EQUITY", "marketCap": 500.0, "currentPrice": 5.0,
                "epsCurrentYear": 0.25, "forwardEps": 0.25, "nextFiscalYearEnd": fye},
        "BBB2": {"longName": "B Co", "quoteType": "EQUITY", "marketCap": 500.0, "currentPrice": 5.1,
                 "epsCurrentYear": 0.25, "forwardEps": 0.25, "nextFiscalYearEnd": fye},
        "ETF": {"longName": "Fund", "quoteType": "ETF", "marketCap": 9e9, "currentPrice": 1.0},
        "BAD": {"longName": "No price", "quoteType": "EQUITY", "marketCap": None},
    }
    comp = company_rows(infos)
    assert sorted(comp["name"]) == ["A Co", "B Co"]
    asof = date(2026, 6, 1)  # more than a full FY1 ahead -> weight 1 -> NTM = FY1
    a = aggregate(comp, asof)
    # A: 100 shares x 0.5 = 50 earnings; B: 100 shares x 0.25 = 25 -> P/E = 1500 / 75
    assert a["fwd_pe"] == pytest.approx(20.0)
    assert a["fwd_growth"] == pytest.approx(((100 * 0.6 + 100 * 0.25) / 75 - 1) * 100)


def test_sec_frames_q4_derivation_and_matched_growth(fixtures):
    from market_heatmap.providers import sec_earnings as se

    vals = se.frame_values(json.loads((fixtures / "sec_frame_netincome.json").read_text()), {320193, 789019})
    assert set(vals) == {320193, 789019} and all(v > 0 for v in vals.values())
    assert se.quarters_back(date(2026, 10, 17), 3) == [(2026, 1), (2026, 2), (2026, 3)]
    assert se.quarters_back(date(2026, 2, 1), 2) == [(2025, 3), (2025, 4)]
    q = {(2024, i): {1: 10.0, 2: 5.0} for i in (1, 2, 3)}
    q[(2024, 4)] = {2: 5.0}  # company 1 filed no separate Q4
    q.update({(2025, i): {1: 12.0, 2: 5.0} for i in (1, 2, 3, 4)})
    full = se.build_quarterly(q, {2024: {1: 50.0}})
    assert full[(2024, 4)][1] == pytest.approx(20.0)  # annual 50 - (10+10+10)
    g = se.ttm_growth(full, {1, 2, 3}, min_coverage=0.6)
    assert len(g) == 1 and g["obs_date"].iloc[0] == date(2025, 12, 31)
    assert g["value"].iloc[0] == pytest.approx(((48 + 20) / (50 + 20) - 1) * 100)
    assert g["meta"].iloc[0]["n_companies"] == 2
    assert se.ttm_growth(full, {1, 2, 3}, min_coverage=0.9).empty  # company 3 never filed


def test_wikipedia_cik_table():
    from market_heatmap.providers.sec_earnings import parse_wiki_ciks

    html = ('<table id="constituents"><tr><th>Symbol</th><th>Security</th><th>CIK</th></tr>'
            '<tr><td>BRK.B</td><td>Berkshire</td><td>0001067983</td></tr>'
            '<tr><td>AAPL</td><td>Apple</td><td>320193</td></tr></table>')
    assert parse_wiki_ciks(html) == {"BRK-B": 1067983, "AAPL": 320193}
