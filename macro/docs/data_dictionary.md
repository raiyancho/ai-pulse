# Data dictionary

_Generated from `config/indicators.yaml` and `config/markets.yaml` by `market-heatmap docs`. Do not edit by hand._

Classification: **EXACT_OR_CLOSE** = directly reproducible from the named source; **PROXY** = economically similar but not identical; **UNAVAILABLE** = no reliable free/compliant source (row shown as N/A, never filled).

Units: values are stored in display units - `%` and `pp` are percent numbers (e.g. -5.3 = -5.3 %), `bp` are basis points (FRED percent x 100), probabilities are 0-100.

| Classification | Count |
|---|---|
| EXACT_OR_CLOSE | 80 |
| PROXY | 22 |
| UNAVAILABLE | 3 |

## Equities

### S&P 500 (close)  (`spx_level`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `^GSPC:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** index
- **Calculation:** S&P 500 price index daily close. (transform `level`)
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `window`

### S&P 500 1-wk change  (`spx_chg_1w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `^GSPC:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** %
- **Calculation:** Close / close as of 7 calendar days earlier - 1 (equals Friday-to-Friday in the weekly view). (transform `pct_change`, params {'days': 7})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-3, 0, 3]

### S&P 500 weekly range (high-low)  (`spx_range_1w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `^GSPC:close`, `^GSPC:high`, `^GSPC:low`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** %
- **Calculation:** (Highest intraday high - lowest intraday low over the trailing 7 calendar days) / close 7 days earlier. In the weekly view this is the Monday-Friday range. (transform `range_pct`, params {'days': 7})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### S&P 500 % from all-time high  (`spx_dd_ath`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `^GSPC:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** %
- **Calculation:** Close / running maximum close since 2000-01-01 - 1 (index ATHs are all after 2000). (transform `drawdown_ath`)
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-15, -5, 0]

### S&P 500 % from 52-wk high  (`spx_dd_52w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `^GSPC:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** %
- **Calculation:** Close / max close over trailing 365 calendar days - 1. (transform `drawdown_window`, params {'days': 365})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-15, -5, 0]

### S&P 500 forward P/E (bottom-up consensus)  (`spx_fwd_pe`)

- **Classification:** PROXY
- **Upstream provider:** Computed in this project from the inputs listed
- **Source series:** `fwd_pe`
- **Endpoint:** n/a
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Computed by this project; see method.
- **Source units:** x -> **displayed as:** x
- **Calculation:** Sum of constituents' market caps / sum of next-12-month consensus earnings. Per company NTM EPS = time-weighted blend of current- and next-fiscal-year consensus (Yahoo Finance); share classes de-duplicated. History: Yahoo's consensus 7/30/60/90 days ago at those days' closes, then one value per session. (transform `level`)
- **Usage / redistribution:** Derived values; inherit the terms of their inputs.
- **Match to Timmer's metric:** FactSet/LSEG forward P/E use their own consensus and float-adjusted index weights; levels can differ by ~0.5-1.5 turns, direction of change is comparable.
- **Coloring:** direction `down_good`, scale `history`

### S&P 500 trailing 12-mo earnings growth (SEC filings)  (`spx_eps_ttm_growth`)

- **Classification:** PROXY
- **Upstream provider:** Computed in this project from the inputs listed
- **Source series:** `ttm_earnings_growth`
- **Endpoint:** n/a
- **Credentials:** none
- **Update frequency:** quarterly
- **Publication lag used:** 50 day(s) after the observation date
- **History available:** Computed by this project; see method.
- **Source units:** percent -> **displayed as:** %
- **Calculation:** Aggregate GAAP net income (us-gaap:NetIncomeLoss, SEC XBRL frames) of current constituents with 8 quarters of filings: TTM vs TTM a year earlier. Updates as each quarter's filings reach 75% coverage; shown 50 days after quarter end. (transform `level`)
- **Usage / redistribution:** Derived values; inherit the terms of their inputs.
- **Match to Timmer's metric:** Index EPS growth uses operating EPS and the index divisor; this uses GAAP net income dollars, so one-off items can move it more.
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-10, 0, 15]

### S&P 500 forward EPS growth (next FY vs current FY)  (`spx_eps_fwd_growth`)

- **Classification:** PROXY
- **Upstream provider:** Computed in this project from the inputs listed
- **Source series:** `fwd_eps_growth`
- **Endpoint:** n/a
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Computed by this project; see method.
- **Source units:** percent -> **displayed as:** %
- **Calculation:** Sum over constituents of shares x next-fiscal-year consensus EPS / sum of shares x current-fiscal-year consensus EPS - 1 (same consensus basis, Yahoo Finance). (transform `level`)
- **Usage / redistribution:** Derived values; inherit the terms of their inputs.
- **Match to Timmer's metric:** FactSet's forward 12-month growth compares NTM estimates with trailing actuals; this compares consecutive fiscal-year estimates.
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [0, 8, 16]

### % of S&P 500 above 50-day MA  (`spx_breadth_50`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Computed in this project from the inputs listed
- **Source series:** `breadth_50`
- **Endpoint:** n/a
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Computed by this project; see method.
- **Source units:** percent -> **displayed as:** %
- **Calculation:** Share of current SPY holdings (S&P 500 constituents) whose close is above their own 50-day simple moving average of closes. Survivorship bias in backfilled history (see methodology). (transform `level`)
- **Usage / redistribution:** Derived values; inherit the terms of their inputs.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [20, 50, 80]

### % of S&P 500 above 200-day MA  (`spx_breadth_200`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Computed in this project from the inputs listed
- **Source series:** `breadth_200`
- **Endpoint:** n/a
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Computed by this project; see method.
- **Source units:** percent -> **displayed as:** %
- **Calculation:** As above with a 200-day SMA. (transform `level`)
- **Usage / redistribution:** Derived values; inherit the terms of their inputs.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [20, 50, 80]

### CNN Fear & Greed Index  (`cnn_fear_greed`)

- **Classification:** UNAVAILABLE
- **Why unavailable:** CNN offers no public/documented API; the only machine access is an undocumented internal endpoint, which this project does not use (no compliant access).
- **What it would need:** Proprietary CNN composite of 7 indicators.

### VIX  (`vix`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `^VIX:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** index
- **Calculation:** Cboe VIX daily close. (transform `level`)
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### Equal- vs cap-weight S&P, 13-wk rel.  (`ew_vs_cw_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `^GSPC:close`, `^SPXEW:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** pp
- **Calculation:** 13-week price return of S&P 500 Equal Weight index minus 13-week price return of S&P 500, in percentage points. (transform `relative_return`, params {'days': 91})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-4, 0, 4]

### Small vs large caps (IWM vs SPY), 13-wk rel.  (`small_vs_large_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `IWM:adjclose`, `SPY:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** pp
- **Calculation:** 13-week total return of the Russell 2000 ETF minus that of SPY (percentage points); positive = broadening into small caps. (transform `relative_return`, params {'days': 91})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-6, 0, 6]

### Cyclicals vs defensives (XLY vs XLP), 13-wk rel.  (`cyclical_vs_defensive_13w`)

- **Classification:** PROXY
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `XLP:adjclose`, `XLY:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** pp
- **Calculation:** 13-week total return of consumer discretionary minus consumer staples sector ETFs; a risk-appetite gauge. (transform `relative_return`, params {'days': 91})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-8, 0, 8]

### Developed ex-US vs US (EFA vs SPY), 13-wk rel.  (`efa_vs_spy_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `EFA:adjclose`, `SPY:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** pp
- **Calculation:** 13-week total return of MSCI EAFE ETF minus SPY, in USD (includes currency effects). (transform `relative_return`, params {'days': 91})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `fixed`, thresholds [-6, 0, 6]

### Emerging markets vs US (EEM vs SPY), 13-wk rel.  (`eem_vs_spy_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `EEM:adjclose`, `SPY:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** pp
- **Calculation:** 13-week total return of MSCI Emerging Markets ETF minus SPY, in USD. (transform `relative_return`, params {'days': 91})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `fixed`, thresholds [-6, 0, 6]

### VIX term structure (VIX / VIX3M)  (`vix_term_structure`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `^VIX3M:close`, `^VIX:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** ratio
- **Calculation:** Spot VIX divided by 3-month VIX. Below 1 (contango) is normal; above 1 (backwardation) signals acute stress. (transform `ratio`)
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `fixed`, thresholds [0.85, 0.95, 1.05]

### S&P 500 13-wk realized vol  (`spx_rvol_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `^GSPC:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** %
- **Calculation:** Std. dev. of daily log returns over the trailing 91 calendar days (~63 sessions) x sqrt(252). (transform `realized_vol`, params {'days': 91})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

## Artificial Intelligence

### H100 rental, $/GPU-hr (Ornn OCPI)  (`h100_rental`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Ornn Data public indices (OCPI GPU rental, OTPI token price)
- **Source series:** `gpu:H100 SXM`
- **Endpoint:** https://data.ornn.com/api/public-index/gpu/<GPU>/index-history and /api/public-index/otpi?lab=<lab>
- **Credentials:** none (free Index tier, no account)
- **Update frequency:** Daily (business days)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** $/GPU-hr
- **Calculation:** Ornn Compute Price Index for H100 SXM: daily settled rental price from executed trades (USD per GPU-hour), settled 4:00 pm ET. (transform `level`)
- **Usage / redistribution:** Free tier: trailing 3 months daily, internal/personal use. Redistribution or publishing requires an Ornn commercial license with attribution - keep outputs private.
- **Match to Timmer's metric:** A published GPU rental price index; other indices (Silicon Data SDH100RT, SemiAnalysis) use different samples and can differ in level.
- **Coloring:** direction `neutral`, scale `window`

### H100 rental 12 mo ahead, $/GPU-hr (Polymarket)  (`h100_pirp_12m`)

- **Classification:** PROXY
- **Upstream provider:** Polymarket compute markets (GPU rental price ladders, Gamma public API)
- **Source series:** `h100-average-rental-price`
- **Endpoint:** https://gamma-api.polymarket.com/events?series_slug=<chip>-average-rental-price&closed=false
- **Credentials:** none
- **Update frequency:** Snapshot per run (current advertised price; no history before first collection)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** $/GPU-hr
- **Calculation:** Polymarket-implied Rental Price (PIRP) 12 months after the run date. Each contract month is a ladder of 'Above $X' markets settling on that month's average Ornn OCPI-H100. Its PIRP is the mean of the 20th to 80th percentiles of the distribution the ladder implies (Yes prices, made non-increasing, interpolated linearly between strikes). The two months around the target date are interpolated, each placed mid-month. One snapshot per run (Gamma API). (transform `level`)
- **Usage / redistribution:** Polymarket API terms; read-only public market data. The contracts settle on Ornn's OCPI indices (see ornn).
- **Match to Timmer's metric:** polymarket.com/compute shows the PIRP for each contract month (this method matched it to the cent on Nov 26, 2026). This row interpolates to a fixed 12-month horizon, so it sits between the two months the site shows around that date.
- **Coloring:** direction `neutral`, scale `window`

### H100 12 mo ahead vs now, % (Polymarket)  (`h100_pirp_vs_spot`)

- **Classification:** PROXY
- **Upstream provider:** Ornn Data public indices (OCPI GPU rental, OTPI token price); Polymarket compute markets (GPU rental price ladders, Gamma public API)
- **Source series:** `gpu:H100 SXM`, `h100-average-rental-price`
- **Endpoint:** https://data.ornn.com/api/public-index/gpu/<GPU>/index-history and /api/public-index/otpi?lab=<lab> | https://gamma-api.polymarket.com/events?series_slug=<chip>-average-rental-price&closed=false
- **Credentials:** none; none (free Index tier, no account)
- **Update frequency:** Daily (business days), Snapshot per run (current advertised price; no history before first collection)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** %
- **Calculation:** (PIRP 12 months ahead / Ornn OCPI H100 SXM as of the same date - 1) x 100. polymarket.com/compute shows the same comparison, month by month, against the current Ornn index. (transform `pct_diff`)
- **Usage / redistribution:** Free tier: trailing 3 months daily, internal/personal use. Redistribution or publishing requires an Ornn commercial license with attribution - keep outputs private. Polymarket API terms; read-only public market data. The contracts settle on Ornn's OCPI indices (see ornn).
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `fixed`, thresholds [-30, 0, 30]

### A100 rental, $/GPU-hr (Ornn OCPI)  (`a100_rental`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Ornn Data public indices (OCPI GPU rental, OTPI token price)
- **Source series:** `gpu:A100 SXM4`
- **Endpoint:** https://data.ornn.com/api/public-index/gpu/<GPU>/index-history and /api/public-index/otpi?lab=<lab>
- **Credentials:** none (free Index tier, no account)
- **Update frequency:** Daily (business days)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** $/GPU-hr
- **Calculation:** Ornn Compute Price Index for A100 SXM4 (USD per GPU-hour). (transform `level`)
- **Usage / redistribution:** Free tier: trailing 3 months daily, internal/personal use. Redistribution or publishing requires an Ornn commercial license with attribution - keep outputs private.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `window`

### H200 rental, $/GPU-hr (Ornn OCPI)  (`h200_rental`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Ornn Data public indices (OCPI GPU rental, OTPI token price)
- **Source series:** `gpu:H200`
- **Endpoint:** https://data.ornn.com/api/public-index/gpu/<GPU>/index-history and /api/public-index/otpi?lab=<lab>
- **Credentials:** none (free Index tier, no account)
- **Update frequency:** Daily (business days)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** $/GPU-hr
- **Calculation:** Ornn Compute Price Index for H200 (USD per GPU-hour). (transform `level`)
- **Usage / redistribution:** Free tier: trailing 3 months daily, internal/personal use. Redistribution or publishing requires an Ornn commercial license with attribution - keep outputs private.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `window`

### H200 rental 12 mo ahead, $/GPU-hr (Polymarket)  (`h200_pirp_12m`)

- **Classification:** PROXY
- **Upstream provider:** Polymarket compute markets (GPU rental price ladders, Gamma public API)
- **Source series:** `h200-average-rental-price`
- **Endpoint:** https://gamma-api.polymarket.com/events?series_slug=<chip>-average-rental-price&closed=false
- **Credentials:** none
- **Update frequency:** Snapshot per run (current advertised price; no history before first collection)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** $/GPU-hr
- **Calculation:** As for the H100: the PIRP 12 months ahead, from the H200 ladders settling on Ornn OCPI-H200. (transform `level`)
- **Usage / redistribution:** Polymarket API terms; read-only public market data. The contracts settle on Ornn's OCPI indices (see ornn).
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `window`

### H200 12 mo ahead vs now, % (Polymarket)  (`h200_pirp_vs_spot`)

- **Classification:** PROXY
- **Upstream provider:** Ornn Data public indices (OCPI GPU rental, OTPI token price); Polymarket compute markets (GPU rental price ladders, Gamma public API)
- **Source series:** `gpu:H200`, `h200-average-rental-price`
- **Endpoint:** https://data.ornn.com/api/public-index/gpu/<GPU>/index-history and /api/public-index/otpi?lab=<lab> | https://gamma-api.polymarket.com/events?series_slug=<chip>-average-rental-price&closed=false
- **Credentials:** none; none (free Index tier, no account)
- **Update frequency:** Daily (business days), Snapshot per run (current advertised price; no history before first collection)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** %
- **Calculation:** (PIRP 12 months ahead / Ornn OCPI H200 as of the same date - 1) x 100. (transform `pct_diff`)
- **Usage / redistribution:** Free tier: trailing 3 months daily, internal/personal use. Redistribution or publishing requires an Ornn commercial license with attribution - keep outputs private. Polymarket API terms; read-only public market data. The contracts settle on Ornn's OCPI indices (see ornn).
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `fixed`, thresholds [-30, 0, 30]

### B200 rental, $/GPU-hr (Ornn OCPI)  (`b200_rental`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Ornn Data public indices (OCPI GPU rental, OTPI token price)
- **Source series:** `gpu:B200`
- **Endpoint:** https://data.ornn.com/api/public-index/gpu/<GPU>/index-history and /api/public-index/otpi?lab=<lab>
- **Credentials:** none (free Index tier, no account)
- **Update frequency:** Daily (business days)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** $/GPU-hr
- **Calculation:** Ornn Compute Price Index for B200 (USD per GPU-hour). (transform `level`)
- **Usage / redistribution:** Free tier: trailing 3 months daily, internal/personal use. Redistribution or publishing requires an Ornn commercial license with attribution - keep outputs private.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `window`

### B200 rental 12 mo ahead, $/GPU-hr (Polymarket)  (`b200_pirp_12m`)

- **Classification:** PROXY
- **Upstream provider:** Polymarket compute markets (GPU rental price ladders, Gamma public API)
- **Source series:** `b200-average-rental-price`
- **Endpoint:** https://gamma-api.polymarket.com/events?series_slug=<chip>-average-rental-price&closed=false
- **Credentials:** none
- **Update frequency:** Snapshot per run (current advertised price; no history before first collection)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** $/GPU-hr
- **Calculation:** As for the H100: the PIRP 12 months ahead, from the B200 ladders settling on Ornn OCPI-B200. (transform `level`)
- **Usage / redistribution:** Polymarket API terms; read-only public market data. The contracts settle on Ornn's OCPI indices (see ornn).
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `window`

### B200 12 mo ahead vs now, % (Polymarket)  (`b200_pirp_vs_spot`)

- **Classification:** PROXY
- **Upstream provider:** Ornn Data public indices (OCPI GPU rental, OTPI token price); Polymarket compute markets (GPU rental price ladders, Gamma public API)
- **Source series:** `b200-average-rental-price`, `gpu:B200`
- **Endpoint:** https://data.ornn.com/api/public-index/gpu/<GPU>/index-history and /api/public-index/otpi?lab=<lab> | https://gamma-api.polymarket.com/events?series_slug=<chip>-average-rental-price&closed=false
- **Credentials:** none; none (free Index tier, no account)
- **Update frequency:** Daily (business days), Snapshot per run (current advertised price; no history before first collection)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** %
- **Calculation:** (PIRP 12 months ahead / Ornn OCPI B200 as of the same date - 1) x 100. (transform `pct_diff`)
- **Usage / redistribution:** Free tier: trailing 3 months daily, internal/personal use. Redistribution or publishing requires an Ornn commercial license with attribution - keep outputs private. Polymarket API terms; read-only public market data. The contracts settle on Ornn's OCPI indices (see ornn).
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `fixed`, thresholds [-30, 0, 30]

### B300 rental, $/GPU-hr (Ornn OCPI)  (`b300_rental`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Ornn Data public indices (OCPI GPU rental, OTPI token price)
- **Source series:** `gpu:B300`
- **Endpoint:** https://data.ornn.com/api/public-index/gpu/<GPU>/index-history and /api/public-index/otpi?lab=<lab>
- **Credentials:** none (free Index tier, no account)
- **Update frequency:** Daily (business days)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** $/GPU-hr
- **Calculation:** Ornn Compute Price Index for B300 (USD per GPU-hour). (transform `level`)
- **Usage / redistribution:** Free tier: trailing 3 months daily, internal/personal use. Redistribution or publishing requires an Ornn commercial license with attribution - keep outputs private.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `window`

### B300 rental 12 mo ahead, $/GPU-hr (Polymarket)  (`b300_pirp_12m`)

- **Classification:** PROXY
- **Upstream provider:** Polymarket compute markets (GPU rental price ladders, Gamma public API)
- **Source series:** `b300-average-rental-price`
- **Endpoint:** https://gamma-api.polymarket.com/events?series_slug=<chip>-average-rental-price&closed=false
- **Credentials:** none
- **Update frequency:** Snapshot per run (current advertised price; no history before first collection)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** $/GPU-hr
- **Calculation:** As for the H100: the PIRP 12 months ahead, from the B300 ladders settling on Ornn OCPI-B300. (transform `level`)
- **Usage / redistribution:** Polymarket API terms; read-only public market data. The contracts settle on Ornn's OCPI indices (see ornn).
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `window`

### B300 12 mo ahead vs now, % (Polymarket)  (`b300_pirp_vs_spot`)

- **Classification:** PROXY
- **Upstream provider:** Ornn Data public indices (OCPI GPU rental, OTPI token price); Polymarket compute markets (GPU rental price ladders, Gamma public API)
- **Source series:** `b300-average-rental-price`, `gpu:B300`
- **Endpoint:** https://data.ornn.com/api/public-index/gpu/<GPU>/index-history and /api/public-index/otpi?lab=<lab> | https://gamma-api.polymarket.com/events?series_slug=<chip>-average-rental-price&closed=false
- **Credentials:** none; none (free Index tier, no account)
- **Update frequency:** Daily (business days), Snapshot per run (current advertised price; no history before first collection)
- **History available:** 
- **Source units:** USD/GPU-hr -> **displayed as:** %
- **Calculation:** (PIRP 12 months ahead / Ornn OCPI B300 as of the same date - 1) x 100. (transform `pct_diff`)
- **Usage / redistribution:** Free tier: trailing 3 months daily, internal/personal use. Redistribution or publishing requires an Ornn commercial license with attribution - keep outputs private. Polymarket API terms; read-only public market data. The contracts settle on Ornn's OCPI indices (see ornn).
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `fixed`, thresholds [-30, 0, 30]

### Anthropic token price index, $/M tok (Ornn OTPI)  (`otpi_anthropic`)

- **Classification:** PROXY
- **Upstream provider:** Ornn Data public indices (OCPI GPU rental, OTPI token price)
- **Source series:** `otpi:anthropic`
- **Endpoint:** https://data.ornn.com/api/public-index/gpu/<GPU>/index-history and /api/public-index/otpi?lab=<lab>
- **Credentials:** none (free Index tier, no account)
- **Update frequency:** Daily (business days)
- **History available:** 
- **Source units:** USD/M tokens -> **displayed as:** $/M tok
- **Calculation:** Ornn Token Price Index for Anthropic: daily effective price per million tokens across the lab's models (Ornn methodology). (transform `level`)
- **Usage / redistribution:** Free tier: trailing 3 months daily, internal/personal use. Redistribution or publishing requires an Ornn commercial license with attribution - keep outputs private.
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `window`

### OpenAI token price index, $/M tok (Ornn OTPI)  (`otpi_openai`)

- **Classification:** PROXY
- **Upstream provider:** Ornn Data public indices (OCPI GPU rental, OTPI token price)
- **Source series:** `otpi:openai`
- **Endpoint:** https://data.ornn.com/api/public-index/gpu/<GPU>/index-history and /api/public-index/otpi?lab=<lab>
- **Credentials:** none (free Index tier, no account)
- **Update frequency:** Daily (business days)
- **History available:** 
- **Source units:** USD/M tokens -> **displayed as:** $/M tok
- **Calculation:** Ornn Token Price Index for OpenAI (USD per million tokens). (transform `level`)
- **Usage / redistribution:** Free tier: trailing 3 months daily, internal/personal use. Redistribution or publishing requires an Ornn commercial license with attribution - keep outputs private.
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `window`

### Google token price index, $/M tok (Ornn OTPI)  (`otpi_google`)

- **Classification:** PROXY
- **Upstream provider:** Ornn Data public indices (OCPI GPU rental, OTPI token price)
- **Source series:** `otpi:google`
- **Endpoint:** https://data.ornn.com/api/public-index/gpu/<GPU>/index-history and /api/public-index/otpi?lab=<lab>
- **Credentials:** none (free Index tier, no account)
- **Update frequency:** Daily (business days)
- **History available:** 
- **Source units:** USD/M tokens -> **displayed as:** $/M tok
- **Calculation:** Ornn Token Price Index for Google (USD per million tokens). (transform `level`)
- **Usage / redistribution:** Free tier: trailing 3 months daily, internal/personal use. Redistribution or publishing requires an Ornn commercial license with attribution - keep outputs private.
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `window`

### Claude Opus 5.5, $/M tokens (3:1 blend)  (`llm_price_opus`)

- **Classification:** PROXY
- **Upstream provider:** OpenRouter public model catalogue
- **Source series:** `anthropic/claude-opus-5.5`
- **Endpoint:** https://openrouter.ai/api/v1/models
- **Credentials:** none
- **Update frequency:** Snapshot per run (current advertised price; no history before first collection)
- **History available:** No - current list prices only; history accumulates from first run.
- **Source units:** USD/M tokens -> **displayed as:** $/M tok
- **Calculation:** OpenRouter list price, (3 x input + 1 x output) / 4 per million tokens. Snapshot; constant model ID so observations are comparable over time. (transform `level`)
- **Usage / redistribution:** Public catalogue of list prices per token as shown by OpenRouter at retrieval time.
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `window`

### GPT-6 Sol, $/M tokens (3:1 blend)  (`llm_price_gpt`)

- **Classification:** PROXY
- **Upstream provider:** OpenRouter public model catalogue
- **Source series:** `openai/gpt-6-sol`
- **Endpoint:** https://openrouter.ai/api/v1/models
- **Credentials:** none
- **Update frequency:** Snapshot per run (current advertised price; no history before first collection)
- **History available:** No - current list prices only; history accumulates from first run.
- **Source units:** USD/M tokens -> **displayed as:** $/M tok
- **Calculation:** As above. (transform `level`)
- **Usage / redistribution:** Public catalogue of list prices per token as shown by OpenRouter at retrieval time.
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `window`

### Gemini 4 Argon, $/M tokens (3:1 blend)  (`llm_price_gemini`)

- **Classification:** PROXY
- **Upstream provider:** OpenRouter public model catalogue
- **Source series:** `google/gemini-4-argon`
- **Endpoint:** https://openrouter.ai/api/v1/models
- **Credentials:** none
- **Update frequency:** Snapshot per run (current advertised price; no history before first collection)
- **History available:** No - current list prices only; history accumulates from first run.
- **Source units:** USD/M tokens -> **displayed as:** $/M tok
- **Calculation:** As above. (transform `level`)
- **Usage / redistribution:** Public catalogue of list prices per token as shown by OpenRouter at retrieval time.
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `neutral`, scale `window`

### Mag 7 (equal wt) 13-wk return  (`mag7_ret_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `AAPL:adjclose`, `AMZN:adjclose`, `GOOGL:adjclose`, `META:adjclose`, `MSFT:adjclose`, `NVDA:adjclose`, `TSLA:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** %
- **Calculation:** 13-week total return of an equal-weight, daily-rebalanced basket of AAPL, MSFT, GOOGL, AMZN, META, NVDA, TSLA (adjusted closes). (transform `pct_change`, params {'days': 91})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-10, 0, 10]

### Mag 7 vs S&P 500 13-wk correlation  (`mag7_corr_spx_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `AAPL:adjclose`, `AMZN:adjclose`, `GOOGL:adjclose`, `META:adjclose`, `MSFT:adjclose`, `NVDA:adjclose`, `SPY:adjclose`, `TSLA:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** corr
- **Calculation:** Pearson correlation of 13 non-overlapping weekly (7-calendar-day) total returns: Mag 7 equal-weight basket vs SPY. (transform `corr_weekly`, params {'weeks': 13})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `fixed`, thresholds [0, 0.6, 1]

### Semiconductors (SOXX) 13-wk return  (`soxx_ret_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `SOXX:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** %
- **Calculation:** 13-week total return of iShares Semiconductor ETF. (transform `pct_change`, params {'days': 91})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-15, 0, 15]

### SMH vs SPY, 13-wk rel.  (`smh_rel_spy_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `SMH:adjclose`, `SPY:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** pp
- **Calculation:** 13-week total return of SMH minus that of SPY (percentage points). (transform `relative_return`, params {'days': 91})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-10, 0, 10]

### AI infra basket vs equal-wt S&P, 13-wk  (`ai_vs_ew_13w`)

- **Classification:** PROXY
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `AMD:adjclose`, `ANET:adjclose`, `AVGO:adjclose`, `CEG:adjclose`, `MU:adjclose`, `NVDA:adjclose`, `ORCL:adjclose`, `RSP:adjclose`, `TSM:adjclose`, `VRT:adjclose`, `VST:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** pp
- **Calculation:** 13-week total return of the configured AI infrastructure basket (NVDA, AVGO, AMD, TSM, MU, ANET, VRT, ORCL, CEG, VST; equal weight) minus RSP (equal-weight S&P 500 ETF). (transform `relative_return`, params {'days': 91})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Basket composition is this project's choice (config/indicators.yaml -> baskets.ai_infra).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-10, 0, 10]

## Energy & Geopolitics

### WTI crude spot ($/bbl)  (`wti_spot`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** U.S. Energy Information Administration
- **Source series:** `PET.RWTC.D`
- **Endpoint:** https://api.eia.gov/v2/seriesid/<V1 ID> (with EIA_API_KEY) or https://www.eia.gov/dnav/<pet|ng>/hist_xls/<ID><freq>.xls (keyless)
- **Credentials:** Optional free EIA_API_KEY; official history spreadsheets used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - decades of history in EIA files/API. Stored from backfill start (6 yrs).
- **Source units:** USD/bbl -> **displayed as:** $/bbl
- **Calculation:** EIA Cushing WTI spot price FOB (not a futures price). (transform `level`)
- **Usage / redistribution:** U.S. government public-domain data; EIA asks for attribution.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### Brent crude spot ($/bbl)  (`brent_spot`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** U.S. Energy Information Administration
- **Source series:** `PET.RBRTE.D`
- **Endpoint:** https://api.eia.gov/v2/seriesid/<V1 ID> (with EIA_API_KEY) or https://www.eia.gov/dnav/<pet|ng>/hist_xls/<ID><freq>.xls (keyless)
- **Credentials:** Optional free EIA_API_KEY; official history spreadsheets used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - decades of history in EIA files/API. Stored from backfill start (6 yrs).
- **Source units:** USD/bbl -> **displayed as:** $/bbl
- **Calculation:** EIA Europe Brent spot price FOB. (transform `level`)
- **Usage / redistribution:** U.S. government public-domain data; EIA asks for attribution.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### WTI spot 1-wk change  (`wti_chg_1w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** U.S. Energy Information Administration
- **Source series:** `PET.RWTC.D`
- **Endpoint:** https://api.eia.gov/v2/seriesid/<V1 ID> (with EIA_API_KEY) or https://www.eia.gov/dnav/<pet|ng>/hist_xls/<ID><freq>.xls (keyless)
- **Credentials:** Optional free EIA_API_KEY; official history spreadsheets used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - decades of history in EIA files/API. Stored from backfill start (6 yrs).
- **Source units:** USD/bbl -> **displayed as:** %
- **Calculation:** WTI spot / WTI spot as of 7 calendar days earlier - 1. (transform `pct_change`, params {'days': 7})
- **Usage / redistribution:** U.S. government public-domain data; EIA asks for attribution.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `fixed`, thresholds [-8, 0, 8]

### WTI spot 13-wk change  (`wti_chg_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** U.S. Energy Information Administration
- **Source series:** `PET.RWTC.D`
- **Endpoint:** https://api.eia.gov/v2/seriesid/<V1 ID> (with EIA_API_KEY) or https://www.eia.gov/dnav/<pet|ng>/hist_xls/<ID><freq>.xls (keyless)
- **Credentials:** Optional free EIA_API_KEY; official history spreadsheets used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - decades of history in EIA files/API. Stored from backfill start (6 yrs).
- **Source units:** USD/bbl -> **displayed as:** %
- **Calculation:** WTI spot / WTI spot as of 91 calendar days earlier - 1. (transform `pct_change`, params {'days': 91})
- **Usage / redistribution:** U.S. government public-domain data; EIA asks for attribution.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `fixed`, thresholds [-25, 0, 25]

### WTI futures M1-M2 spread ($/bbl)  (`wti_m1m2`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Computed in this project from the inputs listed
- **Source series:** `wti_m1_m2`
- **Endpoint:** n/a
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Computed by this project; see method.
- **Source units:** USD/bbl -> **displayed as:** $/bbl
- **Calculation:** Front-month minus second-month NYMEX WTI futures (CL) close from Yahoo contract tickers (e.g. CLX26.NYM). Front month = first contract whose CME last trade date is on/after the observation date. Positive = backwardation. History only exists for contracts still listed on Yahoo, so it accumulates going forward. (transform `level`)
- **Usage / redistribution:** Derived values; inherit the terms of their inputs.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `fixed`, thresholds [-1, 0, 2]

### US crude inventories ex-SPR (mn bbl)  (`crude_stocks`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** U.S. Energy Information Administration
- **Source series:** `PET.WCESTUS1.W`
- **Endpoint:** https://api.eia.gov/v2/seriesid/<V1 ID> (with EIA_API_KEY) or https://www.eia.gov/dnav/<pet|ng>/hist_xls/<ID><freq>.xls (keyless)
- **Credentials:** Optional free EIA_API_KEY; official history spreadsheets used otherwise
- **Update frequency:** Weekly
- **Publication lag used:** 5 day(s) after the observation date
- **History available:** Yes - decades of history in EIA files/API. Stored from backfill start (6 yrs).
- **Source units:** thousand bbl -> **displayed as:** mn bbl
- **Calculation:** EIA weekly ending stocks excluding SPR, thousand barrels / 1000. Week ending Friday, released the following Wednesday. (transform `level`, params {'scale': 0.001})
- **Usage / redistribution:** U.S. government public-domain data; EIA asks for attribution.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `history`

### Crude inventories, 5-yr percentile  (`crude_stocks_pctile`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** U.S. Energy Information Administration
- **Source series:** `PET.WCESTUS1.W`
- **Endpoint:** https://api.eia.gov/v2/seriesid/<V1 ID> (with EIA_API_KEY) or https://www.eia.gov/dnav/<pet|ng>/hist_xls/<ID><freq>.xls (keyless)
- **Credentials:** Optional free EIA_API_KEY; official history spreadsheets used otherwise
- **Update frequency:** Weekly
- **Publication lag used:** 5 day(s) after the observation date
- **History available:** Yes - decades of history in EIA files/API. Stored from backfill start (6 yrs).
- **Source units:** thousand bbl -> **displayed as:** pctile
- **Calculation:** Percentile rank (0-100) of the latest weekly level within the trailing 5 years of weekly observations (no look-ahead; not seasonally adjusted). (transform `percentile`, params {'years': 5})
- **Usage / redistribution:** U.S. government public-domain data; EIA asks for attribution.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [10, 50, 90]

### Cushing crude stocks (mn bbl)  (`cushing_stocks`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** U.S. Energy Information Administration
- **Source series:** `PET.W_EPC0_SAX_YCUOK_MBBL.W`
- **Endpoint:** https://api.eia.gov/v2/seriesid/<V1 ID> (with EIA_API_KEY) or https://www.eia.gov/dnav/<pet|ng>/hist_xls/<ID><freq>.xls (keyless)
- **Credentials:** Optional free EIA_API_KEY; official history spreadsheets used otherwise
- **Update frequency:** Weekly
- **Publication lag used:** 5 day(s) after the observation date
- **History available:** Yes - decades of history in EIA files/API. Stored from backfill start (6 yrs).
- **Source units:** thousand bbl -> **displayed as:** mn bbl
- **Calculation:** EIA weekly Cushing, OK ending stocks, thousand barrels / 1000 (the WTI delivery hub). (transform `level`, params {'scale': 0.001})
- **Usage / redistribution:** U.S. government public-domain data; EIA asks for attribution.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `history`

### US retail diesel ($/gal)  (`diesel_retail`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** U.S. Energy Information Administration
- **Source series:** `PET.EMD_EPD2D_PTE_NUS_DPG.W`
- **Endpoint:** https://api.eia.gov/v2/seriesid/<V1 ID> (with EIA_API_KEY) or https://www.eia.gov/dnav/<pet|ng>/hist_xls/<ID><freq>.xls (keyless)
- **Credentials:** Optional free EIA_API_KEY; official history spreadsheets used otherwise
- **Update frequency:** Weekly
- **Publication lag used:** 1 day(s) after the observation date
- **History available:** Yes - decades of history in EIA files/API. Stored from backfill start (6 yrs).
- **Source units:** USD/gal -> **displayed as:** $/gal
- **Calculation:** EIA weekly U.S. No. 2 diesel retail price (Monday survey). (transform `level`)
- **Usage / redistribution:** U.S. government public-domain data; EIA asks for attribution.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### NY Harbor ULSD spot, wholesale ($/gal)  (`ulsd_wholesale`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** U.S. Energy Information Administration
- **Source series:** `PET.EER_EPD2DXL0_PF4_Y35NY_DPG.D`
- **Endpoint:** https://api.eia.gov/v2/seriesid/<V1 ID> (with EIA_API_KEY) or https://www.eia.gov/dnav/<pet|ng>/hist_xls/<ID><freq>.xls (keyless)
- **Credentials:** Optional free EIA_API_KEY; official history spreadsheets used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - decades of history in EIA files/API. Stored from backfill start (6 yrs).
- **Source units:** USD/gal -> **displayed as:** $/gal
- **Calculation:** EIA New York Harbor ultra-low-sulfur No. 2 diesel spot price (wholesale, not retail). (transform `level`)
- **Usage / redistribution:** U.S. government public-domain data; EIA asks for attribution.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### US retail gasoline ($/gal)  (`gasoline_retail`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** U.S. Energy Information Administration
- **Source series:** `PET.EMM_EPM0_PTE_NUS_DPG.W`
- **Endpoint:** https://api.eia.gov/v2/seriesid/<V1 ID> (with EIA_API_KEY) or https://www.eia.gov/dnav/<pet|ng>/hist_xls/<ID><freq>.xls (keyless)
- **Credentials:** Optional free EIA_API_KEY; official history spreadsheets used otherwise
- **Update frequency:** Weekly
- **Publication lag used:** 1 day(s) after the observation date
- **History available:** Yes - decades of history in EIA files/API. Stored from backfill start (6 yrs).
- **Source units:** USD/gal -> **displayed as:** $/gal
- **Calculation:** EIA weekly U.S. all grades, all formulations retail gasoline price. (transform `level`)
- **Usage / redistribution:** U.S. government public-domain data; EIA asks for attribution.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### Henry Hub natural gas spot ($/MMBtu)  (`henry_hub`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** U.S. Energy Information Administration
- **Source series:** `NG.RNGWHHD.D`
- **Endpoint:** https://api.eia.gov/v2/seriesid/<V1 ID> (with EIA_API_KEY) or https://www.eia.gov/dnav/<pet|ng>/hist_xls/<ID><freq>.xls (keyless)
- **Credentials:** Optional free EIA_API_KEY; official history spreadsheets used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - decades of history in EIA files/API. Stored from backfill start (6 yrs).
- **Source units:** USD/MMBtu -> **displayed as:** $/MMBtu
- **Calculation:** EIA Henry Hub natural gas spot price. (transform `level`)
- **Usage / redistribution:** U.S. government public-domain data; EIA asks for attribution.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### Gold, COMEX front-month ($/oz)  (`gold`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `GC=F:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** $/oz
- **Calculation:** COMEX gold continuous front-month futures close (Yahoo GC=F); a futures price, not LBMA spot. (transform `level`)
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `window`

### Broad trade-weighted US dollar  (`usd_broad`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `DTWEXBGS`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** index -> **displayed as:** index
- **Calculation:** Federal Reserve nominal broad dollar index (Jan 2006 = 100), FRED DTWEXBGS. (transform `level`)
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `window`
- **Notes:** Daily values published weekly (H.10, Mondays).

### Copper / gold ratio (x1000)  (`copper_gold`)

- **Classification:** PROXY
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `GC=F:close`, `HG=F:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** ratio
- **Calculation:** COMEX copper (USD/lb) / COMEX gold (USD/oz) front-month futures x 1000; rising = growth optimism, falling = defensiveness. (transform `ratio`, params {'scale': 1000})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `up_good`, scale `history`

### USD / JPY  (`usdjpy`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `JPY=X:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** yen
- **Calculation:** US dollar in Japanese yen (Yahoo FX close); a carry-trade and BoJ-policy gauge. (transform `level`)
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `window`

### Bitcoin (USD)  (`bitcoin`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `BTC-USD:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** $
- **Calculation:** Bitcoin price in USD (Yahoo, 24/7 market; value at each date's last print). (transform `level`)
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `window`

### France 5-yr sovereign CDS  (`france_cds`)

- **Classification:** UNAVAILABLE
- **Why unavailable:** No lawful free source of CDS quotes was found (S&P Global/IHS Markit, Bloomberg, LSEG are paid). No proxy is shown under this label.
- **What it would need:** Sovereign CDS quotes come from dealer/IHS Markit data.

## Rates & Credit

### 10-yr Treasury yield  (`ust10y`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `DGS10`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** %
- **Calculation:** FRED DGS10 (H.15 constant-maturity yield, percent). (transform `level`)
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### 2-yr Treasury yield  (`ust2y`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `DGS2`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** %
- **Calculation:** FRED DGS2. (transform `level`)
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### 10-yr minus 2-yr spread (bp)  (`ust_10s2s`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `DGS10`, `DGS2`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** bp
- **Calculation:** (DGS10 - DGS2) x 100, basis points (equivalent to FRED T10Y2Y x 100). (transform `spread`, params {'scale': 100})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `history`

### 10-yr real (TIPS) yield  (`tips10y`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `DFII10`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** %
- **Calculation:** FRED DFII10. (transform `level`)
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### 10-yr nominal minus real yield (bp)  (`ust10y_nominal_real`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `DFII10`, `DGS10`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** bp
- **Calculation:** (DGS10 - DFII10) x 100 bp: the 10-year breakeven inflation rate implied by on-the-run constant-maturity yields. (transform `spread`, params {'scale': 100})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### 5-yr breakeven inflation  (`breakeven5y`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `T5YIE`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** %
- **Calculation:** FRED T5YIE. (transform `level`)
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### 10-yr term premium (NY Fed ACM)  (`acm_tp10`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of New York - ACM Treasury term premia
- **Source series:** `ACMTP10`
- **Endpoint:** https://www.newyorkfed.org/medialibrary/media/research/data_indicators/ACMTermPremium.xls
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - daily since 1961 (only the latest model vintage is published).
- **Source units:** percent -> **displayed as:** %
- **Calculation:** Adrian-Crump-Moench 10-year term premium, daily, percent (NY Fed ACMTermPremium.xls, sheet 'ACM Daily', column ACMTP10). (transform `level`)
- **Usage / redistribution:** Research data published by the NY Fed (Adrian, Crump & Moench model). Model estimates are revised as the model is re-estimated.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`
- **Notes:** Model estimate; the NY Fed re-estimates history, so only the latest vintage is kept.

### CPI y/y nowcast (Cleveland Fed)  (`cpi_nowcast`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of Cleveland - Inflation Nowcasting
- **Source series:** `CPI Inflation`
- **Endpoint:** https://www.clevelandfed.org/-/media/files/webcharts/inflationnowcasting/nowcast_year.json
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - real-time daily nowcasts since 2013.
- **Source units:** percent -> **displayed as:** %
- **Calculation:** Cleveland Fed daily nowcast of headline CPI y/y for the current calendar month, as published on each date (real-time vintage). (transform `level`)
- **Usage / redistribution:** Public data file behind the Cleveland Fed's nowcasting chart (not a versioned API; format may change).
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### Core CPI y/y nowcast (Cleveland Fed)  (`core_cpi_nowcast`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of Cleveland - Inflation Nowcasting
- **Source series:** `Core CPI Inflation`
- **Endpoint:** https://www.clevelandfed.org/-/media/files/webcharts/inflationnowcasting/nowcast_year.json
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - real-time daily nowcasts since 2013.
- **Source units:** percent -> **displayed as:** %
- **Calculation:** As above for core CPI. (transform `level`)
- **Usage / redistribution:** Public data file behind the Cleveland Fed's nowcasting chart (not a versioned API; format may change).
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### Effective fed funds rate  (`effr`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of New York - Markets Data API
- **Source series:** `unsecured/effr:percentRate`
- **Endpoint:** https://markets.newyorkfed.org/api/rates/{secured/sofr|unsecured/effr}/search.json
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - SOFR since 2018, EFFR since 2016.
- **Source units:** percent -> **displayed as:** %
- **Calculation:** NY Fed EFFR (volume-weighted median), percent. (transform `level`)
- **Usage / redistribution:** Public reference-rate data; NY Fed terms of use apply (attribution).
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `history`
- **Notes:** Rate for business day T, published by the NY Fed at 8am on T+1; shown under T like other market rates (the newest column carries the prior day until publication).

### SOFR  (`sofr`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of New York - Markets Data API
- **Source series:** `secured/sofr:percentRate`
- **Endpoint:** https://markets.newyorkfed.org/api/rates/{secured/sofr|unsecured/effr}/search.json
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - SOFR since 2018, EFFR since 2016.
- **Source units:** percent -> **displayed as:** %
- **Calculation:** NY Fed SOFR, percent. (transform `level`)
- **Usage / redistribution:** Public reference-rate data; NY Fed terms of use apply (attribution).
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `history`
- **Notes:** Rate for business day T, published by the NY Fed at 8am on T+1; shown under T like other market rates (the newest column carries the prior day until publication).

### SOFR 99th percentile  (`sofr99`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of New York - Markets Data API
- **Source series:** `secured/sofr:percentPercentile99`
- **Endpoint:** https://markets.newyorkfed.org/api/rates/{secured/sofr|unsecured/effr}/search.json
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - SOFR since 2018, EFFR since 2016.
- **Source units:** percent -> **displayed as:** %
- **Calculation:** 99th percentile of SOFR transaction rates, published by the NY Fed (same data as FRED SOFR99). (transform `level`)
- **Usage / redistribution:** Public reference-rate data; NY Fed terms of use apply (attribution).
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `window`
- **Notes:** Rate for business day T, published by the NY Fed at 8am on T+1; shown under T like other market rates (the newest column carries the prior day until publication).

### SOFR minus IORB (bp)  (`sofr_iorb`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED; Federal Reserve Bank of New York - Markets Data API
- **Source series:** `IORB`, `secured/sofr:percentRate`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless) | https://markets.newyorkfed.org/api/rates/{secured/sofr|unsecured/effr}/search.json
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise; none
- **Update frequency:** Daily (business days)
- **History available:** Yes - SOFR since 2018, EFFR since 2016. Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** bp
- **Calculation:** (SOFR - interest on reserve balances) x 100 bp; a repo funding-pressure gauge. (transform `spread`, params {'scale': 100})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly. Public reference-rate data; NY Fed terms of use apply (attribution).
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `fixed`, thresholds [-10, 0, 10]
- **Notes:** Rate for business day T, published by the NY Fed at 8am on T+1; shown under T like other market rates (the newest column carries the prior day until publication).

### Investment-grade OAS (bp)  (`ig_oas`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `BAMLC0A0CM`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** bp
- **Calculation:** ICE BofA US Corporate OAS (FRED BAMLC0A0CM, percent) x 100 = basis points. (transform `level`, params {'scale': 100})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`
- **Notes:** ICE BofA data; FRED shows a rolling ~3-year window only.

### IG OAS 1-wk change (bp)  (`ig_oas_chg_1w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `BAMLC0A0CM`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** bp
- **Calculation:** (OAS - OAS as of 7 calendar days earlier) x 100 bp. (transform `change`, params {'days': 7, 'scale': 100})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `fixed`, thresholds [-8, 0, 8]
- **Notes:** ICE BofA data; FRED shows a rolling ~3-year window only.

### High-yield OAS (bp)  (`hy_oas`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `BAMLH0A0HYM2`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** bp
- **Calculation:** ICE BofA US High Yield OAS (FRED BAMLH0A0HYM2, percent) x 100 = basis points. (transform `level`, params {'scale': 100})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`
- **Notes:** ICE BofA data; FRED shows a rolling ~3-year window only.

### HY OAS 1-wk change (bp)  (`hy_oas_chg_1w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `BAMLH0A0HYM2`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** bp
- **Calculation:** (HY OAS - HY OAS as of 7 calendar days earlier) x 100 bp. (transform `change`, params {'days': 7, 'scale': 100})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `fixed`, thresholds [-25, 0, 25]
- **Notes:** ICE BofA data; FRED shows a rolling ~3-year window only.

### 10-yr minus 3-mo spread (bp)  (`ust_10s3m`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `DGS10`, `DGS3MO`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** bp
- **Calculation:** (DGS10 - DGS3MO) x 100 bp; the curve measure in the NY Fed's recession-probability model. Negative = inverted. (transform `spread`, params {'scale': 100})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `history`

### 30-yr mortgage rate  (`mortgage30`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `MORTGAGE30US`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Weekly
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** %
- **Calculation:** Freddie Mac Primary Mortgage Market Survey, 30-year fixed average (weekly, Thursdays). (transform `level`)
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### 5y5y forward inflation expectation  (`breakeven5y5y`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `T5YIFR`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** %
- **Calculation:** FRED T5YIFR: expected average inflation over the five years starting five years from now (from TIPS breakevens). (transform `level`)
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### MOVE index (Treasury volatility)  (`move`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `^MOVE:close`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** index/price -> **displayed as:** index
- **Calculation:** ICE BofAML MOVE index: options-implied volatility of Treasuries (the bond market's VIX). (transform `level`)
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### CCC & lower OAS (bp)  (`ccc_oas`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `BAMLH0A3HYC`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** bp
- **Calculation:** ICE BofA CCC & lower US high-yield OAS (FRED BAMLH0A3HYC, percent) x 100 = basis points; the riskiest credit tier. (transform `level`, params {'scale': 100})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`
- **Notes:** ICE BofA data; FRED shows a rolling ~3-year window only.

### High-yield ETF (HYG) 13-wk return  (`hyg_ret_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `HYG:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** %
- **Calculation:** 13-week total return of HYG (adjusted close). (transform `pct_change`, params {'days': 91})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-3, 0, 3]

### HYG % from 52-wk high  (`hyg_dd_52w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `HYG:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** %
- **Calculation:** Total-return drawdown of HYG from its trailing 365-day high. (transform `drawdown_window`, params {'days': 365})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-8, -2, 0]

### Gold vs long Treasuries 13-wk corr.  (`gold_tlt_corr_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `GLD:adjclose`, `TLT:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** corr
- **Calculation:** Pearson correlation of 13 weekly (7-calendar-day) total returns, GLD vs TLT (20+ yr Treasuries). (transform `corr_weekly`, params {'weeks': 13})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `fixed`, thresholds [-0.6, 0, 0.6]

### S&P 500 vs Treasuries 13-wk corr.  (`spx_ust_corr_13w`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `IEF:adjclose`, `SPY:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** corr
- **Calculation:** Pearson correlation of 13 weekly (7-calendar-day) total returns, SPY vs IEF (7-10 yr Treasuries). Positive = bonds not hedging equities. (transform `corr_weekly`, params {'weeks': 13})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `fixed`, thresholds [-0.6, 0, 0.6]

### Blue Owl (OWL) % from 52-wk high  (`owl_dd_52w`)

- **Classification:** PROXY
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `OWL:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** %
- **Calculation:** Total-return drawdown of Blue Owl Capital stock from its 365-day high; a market-traded gauge of private-credit sentiment. (transform `drawdown_window`, params {'days': 365})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-40, -15, 0]

### Oracle (ORCL) % from 52-wk high  (`orcl_dd_52w`)

- **Classification:** PROXY
- **Upstream provider:** Yahoo Finance via yfinance
- **Source series:** `ORCL:adjclose`
- **Endpoint:** query1/query2.finance.yahoo.com chart API (unofficial, via the yfinance library)
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - stored from backfill start (^GSPC from 2000 for the all-time high).
- **Source units:** USD (adjusted) -> **displayed as:** %
- **Calculation:** Total-return drawdown of Oracle stock from its 365-day high (equity, not credit). (transform `drawdown_window`, params {'days': 365})
- **Usage / redistribution:** Unofficial interface intended for personal/research use under Yahoo's terms; data must not be redistributed. Availability can change without notice.
- **Match to Timmer's metric:** Approximation; see calculation.
- **Coloring:** direction `up_good`, scale `fixed`, thresholds [-40, -15, 0]

### Oracle 5-yr CDS  (`orcl_cds`)

- **Classification:** UNAVAILABLE
- **Why unavailable:** No lawful free source of single-name CDS quotes; the ORCL equity drawdown row above is a separately labeled equity gauge, not a CDS proxy.
- **What it would need:** Single-name CDS spreads are dealer/IHS Markit data.

## Macro & Liquidity

### Chicago Fed financial conditions (NFCI)  (`nfci`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `NFCI`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Weekly
- **Publication lag used:** 5 day(s) after the observation date
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** index -> **displayed as:** index
- **Calculation:** National Financial Conditions Index; 0 = average since 1971, negative = looser than average, positive = tighter. (transform `level`)
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### Fed balance sheet ($tn)  (`fed_balance_sheet`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `WALCL`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Weekly
- **Publication lag used:** 1 day(s) after the observation date
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** USD millions -> **displayed as:** $tn
- **Calculation:** Federal Reserve total assets (H.4.1, Wednesday level), USD millions / 1,000,000. (transform `level`, params {'scale': 1e-06})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `window`

### Bank reserves at the Fed ($tn)  (`bank_reserves`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `WRESBAL`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Weekly
- **Publication lag used:** 1 day(s) after the observation date
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** USD millions -> **displayed as:** $tn
- **Calculation:** Reserve balances with Federal Reserve Banks (H.4.1 week average), USD millions / 1,000,000; falling reserves tighten funding markets. (transform `level`, params {'scale': 1e-06})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `history`

### Overnight reverse repo ($bn)  (`on_rrp`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `RRPONTSYD`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** USD billions -> **displayed as:** $bn
- **Calculation:** Fed overnight reverse repo facility usage, USD billions (excess cash parked at the Fed). (transform `level`)
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `window`

### Initial jobless claims (k)  (`jobless_claims`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `ICSA`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Weekly
- **Publication lag used:** 5 day(s) after the observation date
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** persons -> **displayed as:** k
- **Calculation:** Initial unemployment insurance claims, seasonally adjusted, thousands (week ending Saturday, released the following Thursday). (transform `level`, params {'scale': 0.001})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

### NY Fed Weekly Economic Index  (`weekly_econ_index`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `WEI`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Weekly
- **Publication lag used:** 5 day(s) after the observation date
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** percent -> **displayed as:** %
- **Calculation:** NY Fed WEI: real-activity index scaled to 4-quarter GDP growth (week ending Saturday, released Thursday). (transform `level`)
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `up_good`, scale `history`

### Economic policy uncertainty (7-day avg)  (`policy_uncertainty`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Federal Reserve Bank of St. Louis - FRED
- **Source series:** `USEPUINDXD`
- **Endpoint:** https://api.stlouisfed.org/fred/series/observations (with FRED_API_KEY) or https://fred.stlouisfed.org/graph/fredgraph.csv?id=<ID> (keyless)
- **Credentials:** Optional free FRED_API_KEY; keyless CSV download used otherwise
- **Update frequency:** Daily (business days)
- **History available:** Yes - full history on FRED (ICE BofA OAS: rolling ~3 years only). Stored from backfill start (6 yrs).
- **Source units:** index -> **displayed as:** index
- **Calculation:** Baker-Bloom-Davis daily US Economic Policy Uncertainty index (newspaper-based), trailing 7-day mean to damp day-to-day noise. (transform `rolling_mean`, params {'days': 7})
- **Usage / redistribution:** FRED terms of use; some series (ICE BofA indices) are copyrighted by the original source, available on FRED for a rolling ~3-year window, and must not be redistributed publicly.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `history`

## Politics & Prediction Markets

### House 2026: Democrats win (Kalshi)  (`pm_kalshi_house_dem_2026`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Kalshi public market data API
- **Source series:** `CONTROLH-2026-D`
- **Endpoint:** https://api.elections.kalshi.com/trade-api/v2/markets/<ticker> and /series/<series>/markets/<ticker>/candlesticks
- **Credentials:** none (public market data)
- **Update frequency:** Daily (business days)
- **History available:** Yes - daily candlesticks since market open.
- **Source units:** probability (0-1) -> **displayed as:** prob %
- **Calculation:** Kalshi market CONTROLH-2026-D, outcome 'Yes': implied probability x 100. See config/markets.yaml for the probability definition and the Data Quality sheet for the resolution rules. (transform `level`, params {'scale': 100.0})
- **Usage / redistribution:** Kalshi API terms; market data for personal use.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `fixed`, thresholds [10, 50, 90]

### House 2026: Democrats control (Polymarket)  (`pm_poly_house_dem_2026`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Polymarket Gamma + CLOB public APIs
- **Source series:** `562802`
- **Endpoint:** https://gamma-api.polymarket.com/markets/<id> and https://clob.polymarket.com/prices-history
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - CLOB price history since market creation.
- **Source units:** probability (0-1) -> **displayed as:** prob %
- **Calculation:** Polymarket market 562802, outcome 'Yes': implied probability x 100. See config/markets.yaml for the probability definition and the Data Quality sheet for the resolution rules. (transform `level`, params {'scale': 100.0})
- **Usage / redistribution:** Polymarket API terms; read-only public market data.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `fixed`, thresholds [10, 50, 90]

### Senate 2026: Democrats win (Kalshi)  (`pm_kalshi_senate_dem_2026`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Kalshi public market data API
- **Source series:** `CONTROLS-2026-D`
- **Endpoint:** https://api.elections.kalshi.com/trade-api/v2/markets/<ticker> and /series/<series>/markets/<ticker>/candlesticks
- **Credentials:** none (public market data)
- **Update frequency:** Daily (business days)
- **History available:** Yes - daily candlesticks since market open.
- **Source units:** probability (0-1) -> **displayed as:** prob %
- **Calculation:** Kalshi market CONTROLS-2026-D, outcome 'Yes': implied probability x 100. See config/markets.yaml for the probability definition and the Data Quality sheet for the resolution rules. (transform `level`, params {'scale': 100.0})
- **Usage / redistribution:** Kalshi API terms; market data for personal use.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `fixed`, thresholds [10, 50, 90]

### Senate 2026: Democrats control (Polymarket)  (`pm_poly_senate_dem_2026`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Polymarket Gamma + CLOB public APIs
- **Source series:** `562793`
- **Endpoint:** https://gamma-api.polymarket.com/markets/<id> and https://clob.polymarket.com/prices-history
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - CLOB price history since market creation.
- **Source units:** probability (0-1) -> **displayed as:** prob %
- **Calculation:** Polymarket market 562793, outcome 'Yes': implied probability x 100. See config/markets.yaml for the probability definition and the Data Quality sheet for the resolution rules. (transform `level`, params {'scale': 100.0})
- **Usage / redistribution:** Polymarket API terms; read-only public market data.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `neutral`, scale `fixed`, thresholds [10, 50, 90]

### Fed Dec-2026: hike 25bp (Kalshi)  (`pm_kalshi_fed_dec26_hike25`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Kalshi public market data API
- **Source series:** `KXFEDDECISION-26DEC-H25`
- **Endpoint:** https://api.elections.kalshi.com/trade-api/v2/markets/<ticker> and /series/<series>/markets/<ticker>/candlesticks
- **Credentials:** none (public market data)
- **Update frequency:** Daily (business days)
- **History available:** Yes - daily candlesticks since market open.
- **Source units:** probability (0-1) -> **displayed as:** prob %
- **Calculation:** Kalshi market KXFEDDECISION-26DEC-H25, outcome 'Yes': implied probability x 100. See config/markets.yaml for the probability definition and the Data Quality sheet for the resolution rules. (transform `level`, params {'scale': 100.0})
- **Usage / redistribution:** Kalshi API terms; market data for personal use.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `fixed`, thresholds [10, 50, 90]

### Fed Dec-2026: hike 25bp (Polymarket)  (`pm_poly_fed_dec26_hike25`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Polymarket Gamma + CLOB public APIs
- **Source series:** `3215008`
- **Endpoint:** https://gamma-api.polymarket.com/markets/<id> and https://clob.polymarket.com/prices-history
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - CLOB price history since market creation.
- **Source units:** probability (0-1) -> **displayed as:** prob %
- **Calculation:** Polymarket market 3215008, outcome 'Yes': implied probability x 100. See config/markets.yaml for the probability definition and the Data Quality sheet for the resolution rules. (transform `level`, params {'scale': 100.0})
- **Usage / redistribution:** Polymarket API terms; read-only public market data.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `fixed`, thresholds [10, 50, 90]

### US recession starts in 2026, NBER (Kalshi)  (`pm_kalshi_recession_2026`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Kalshi public market data API
- **Source series:** `KXRECSSNBER-26`
- **Endpoint:** https://api.elections.kalshi.com/trade-api/v2/markets/<ticker> and /series/<series>/markets/<ticker>/candlesticks
- **Credentials:** none (public market data)
- **Update frequency:** Daily (business days)
- **History available:** Yes - daily candlesticks since market open.
- **Source units:** probability (0-1) -> **displayed as:** prob %
- **Calculation:** Kalshi market KXRECSSNBER-26, outcome 'Yes': implied probability x 100. See config/markets.yaml for the probability definition and the Data Quality sheet for the resolution rules. (transform `level`, params {'scale': 100.0})
- **Usage / redistribution:** Kalshi API terms; market data for personal use.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `fixed`, thresholds [10, 50, 90]

### US recession by end-2026 (Polymarket)  (`pm_poly_recession_2026`)

- **Classification:** EXACT_OR_CLOSE
- **Upstream provider:** Polymarket Gamma + CLOB public APIs
- **Source series:** `609655`
- **Endpoint:** https://gamma-api.polymarket.com/markets/<id> and https://clob.polymarket.com/prices-history
- **Credentials:** none
- **Update frequency:** Daily (business days)
- **History available:** Yes - CLOB price history since market creation.
- **Source units:** probability (0-1) -> **displayed as:** prob %
- **Calculation:** Polymarket market 609655, outcome 'Yes': implied probability x 100. See config/markets.yaml for the probability definition and the Data Quality sheet for the resolution rules. (transform `level`, params {'scale': 100.0})
- **Usage / redistribution:** Polymarket API terms; read-only public market data.
- **Match to Timmer's metric:** Computed directly from the named source with the standard definition of the measure (not verified cell-by-cell against Fidelity's table).
- **Coloring:** direction `down_good`, scale `fixed`, thresholds [10, 50, 90]

