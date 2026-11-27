# Test fixtures

| File | Provenance |
|---|---|
| `fred_dgs10.csv` | **Real** response, `fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10`, captured 2026-10-16 |
| `fred_api.json` | **Hand-constructed** from the documented FRED API format (no FRED_API_KEY was available to capture a live response) |
| `eia_v2.json` | **Hand-constructed** from the documented EIA API v2 format (no EIA_API_KEY was available) |
| `eia_diesel_weekly.xls` | **Real** EIA history spreadsheet `EMD_EPD2D_PTE_NUS_DPGw.xls`, captured 2026-10-16 |
| `nyfed_sofr.json` | **Real** NY Fed Markets API response (SOFR search), captured 2026-10-16 |
| `clevfed_nowcast_year.json` | **Real** Cleveland Fed `nowcast_year.json`, trimmed to the last two target months |
| `kalshi_market.json`, `kalshi_candles.json` | **Real** Kalshi public API responses (CONTROLH-2026-D), captured 2026-10-16 |
| `polymarket_market.json`, `polymarket_history.json` | **Real** Polymarket Gamma / CLOB responses (market 562802), captured 2026-10-16 |
| `polymarket_compute_h100.json` | **Real** Polymarket Gamma `events?series_slug=h100-average-rental-price&closed=false`, fields trimmed, captured 2026-11-26 21:54 ET (polymarket.com/compute's H100 PIRPs at that moment are in `test_parsers.py`) |
| `vast_offers.json` | **Real** Vast.ai offer search, fields trimmed |
| `openrouter_models.json` | **Real** OpenRouter catalogue, trimmed to four models |
| `spy_holdings.xlsx` | **Real** State Street SPY daily holdings file, captured 2026-10-16 |
| `ornn_gpu_history.json`, `ornn_otpi.json` | Shape of real Ornn public-index responses (H100 SXM OCPI history, Anthropic OTPI), trimmed, captured 2026-10-17, with **made-up values**: Ornn's terms forbid republishing its data |
| `sec_frame_netincome.json` | **Real** SEC XBRL frame `NetIncomeLoss/USD/CY2026Q1`, trimmed to 7 filers, captured 2026-10-17 |

Tests that use these files exercise parsing only; they never contact the network.
Live checks are in `tests/test_live.py` and run only with `MH_LIVE_TESTS=1`.
