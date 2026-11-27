# Methodology

## 1. Data flow

```
providers (FRED, EIA, Yahoo, NY Fed, Cleveland Fed, SPY holdings, Vast.ai, OpenRouter, Kalshi, Polymarket)
   -> validation (bounds, no future dates, no partial intraday bars)
   -> observations table (raw, per-series revision policy)          <- data/history/series/*.csv (durable)
   -> transforms (config/indicators.yaml)  -> indicator_values table
   -> grid builder (as-of + publication lag + staleness)
   -> PNG (matplotlib) / HTML dashboard (market_heatmap.html) / data_quality_report.csv
```

Raw source observations and transformed indicator values are kept in separate
tables. Transformed values are recomputed from raw data on every run, so
methodology changes apply consistently to the whole history.

## 2. Storage, revisions and vintages

* `observations` primary key: `(series_key, obs_date, vintage_date)`. Ingestion is
  idempotent: re-fetching identical values inserts nothing.
* **track** policy (FRED, EIA, NY Fed rates, Cleveland Fed): if a source later
  revises a value, the original row is kept and a new row is added with
  `vintage_date` = the date the revision was first seen and `status = revised`.
  `Database.get_series(key, as_of_vintage=...)` reconstructs what was known on a date.
* **overwrite** policy (Yahoo prices, ACM term premium, GPU/LLM snapshots): one row per
  date. Yahoo re-bases adjusted closes after every dividend/split and the NY Fed
  re-estimates the ACM model, so only the latest vintage is meaningful. Changes smaller
  than 1e-5 (relative) are treated as float noise and ignored.
* **settle** policy (values computed here, e.g. breadth; prediction-market prices):
  rows can be corrected for `settle_days` (5) and are then frozen, so what was
  recorded at the time is preserved.
* `is_backfill = 1` marks rows first stored more than 7 days after their observation
  date. **Backfilled history is not point-in-time**: it reflects the vintage available
  on the backfill date (revised data, re-estimated models, today's index members).
  The quality report flags affected indicators `HISTORY_NOT_PIT`. Rows collected
  daily from now on are point-in-time.
* Durability: GitHub runners are ephemeral, so the SQLite file is a working copy.
  Every run rehydrates it from `data/history/**.csv` and exports back afterwards.
  The CSVs are written deterministically and only when content changes, so the daily
  commit is a small text diff (typically 5-30 changed lines).

## 3. Time alignment (no look-ahead)

* All "today" logic uses America/New_York and the NYSE calendar (`exchange_calendars`,
  including holidays and 1 p.m. early closes).
* **Daily columns:** the last 20 completed NYSE sessions (a session counts once its
  scheduled close has passed).
* **Weekly columns:** the last session of each of the last 17 *completed* trading weeks
  (Friday, or Thursday when Friday is a holiday). The current week is excluded until its
  last scheduled session has closed.
* **Cell value for column date D:** the newest observation with
  `obs_date <= D` **and** `obs_date + release_lag <= D`. Release lags: EIA weekly
  stocks 5 days (week ending Friday, published Wednesday), retail fuel 1 day, NY Fed
  rates 1 day, market prices 0. A weekly snapshot therefore shows only data that had
  been published by that Friday, and the cell keeps its true observation date (see the
  dashboard: hover any cell).
* **Look-backs are calendar-based** with as-of lookups: a 1-week change is
  `x(t) / x(as of t-7 days) - 1`, a 13-week change uses `t-91 days`, 52-week highs use the
  trailing 365 days. On Fridays this is exactly Friday-to-Friday; in holiday weeks the
  as-of lookup picks Thursday automatically.
* Rolling statistics use only data dated `<= t`. Tests check that changing future
  values never changes past results.

## 4. Calculations

| Transform | Definition |
|---|---|
| `level` | value x `scale` (e.g. OAS percent x 100 = bp; thousand bbl x 0.001 = mn bbl; probability x 100) |
| `spread` | (a - b) x scale; b taken as-of a's date |
| `ratio` | a / b x scale; b taken as-of a's date |
| `pct_diff` | (a / b - 1) x 100: how far a sits above (+) or below (-) b, in percent; b taken as-of a's date |
| `pct_change` | (x_t / x_{t-days} - 1) x 100 |
| `change` | (x_t - x_{t-days}) x scale |
| `drawdown_ath` | (x_t / running max - 1) x 100 (^GSPC history from 2000) |
| `drawdown_window` | (x_t / max over (t-365d, t] - 1) x 100; no value until a full window exists |
| `range_pct` | (max high - min low over (t-7d, t]) / close as of t-7d x 100 |
| `realized_vol` | std of daily log returns over (t-91d, t] x sqrt(252) x 100; needs >= 50 returns |
| `relative_return` | 13-wk % return of a minus that of b (percentage points) |
| `corr_weekly` | Pearson correlation of 13 non-overlapping 7-calendar-day returns ending at t (both series sampled as-of t, t-7d, ..., t-91d) |
| `percentile` | percentile rank (mid-rank for ties) of x_t within (t-5y, t] |
| baskets | equal-weight, daily-rebalanced index of adjusted closes (members missing a price on a day are skipped for that day) |

**Stock/bond correlation instruments:** SPY vs IEF (7-10 yr Treasuries), total-return
(adjusted) prices, weekly returns. **Gold/long Treasuries:** GLD vs TLT.

**Units:** stored values are in display units. Percent quantities are percent numbers
(5.10 = 5.10 %), spreads/OAS are basis points, probabilities 0-100; display formatting
only appends the unit and never rescales. Bounds validation
rejects unit mix-ups (e.g. a yield of 510 is rejected, not stored).

## 5. S&P 500 breadth and survivorship bias

* Universe: today's SPY holdings (State Street daily file; SPY fully replicates the
  S&P 500). Share classes count separately (GOOGL/GOOG), as in the index. Fallbacks:
  the Wikipedia constituents table, then the last saved list (flagged `STALE_UNIVERSE`).
* For each constituent: close (split-adjusted, not dividend-adjusted) vs its own 50-/200-
  session simple moving average. A constituent counts on date t only if it has a close on
  t and a full MA window. Values with < 90 % coverage of the universe are rejected;
  < 98 % are flagged `LOW_COVERAGE`. The full universe is always used; a smaller universe
  is never substituted under the S&P 500 label.
* **Survivorship bias:** the 2-year backfill uses *today's* members, so companies
  removed from the index (often after poor performance) are missing from past dates,
  and recent additions (often strong performers) are included before they joined. This
  tends to bias historical breadth upward. From the first run onward, each day's value
  is computed with that day's membership and frozen after 5 days, and
  `data/history/spx_constituents.csv` logs first/last-seen dates per ticker, so stored
  breadth becomes point-in-time going forward.

## 6. Coloring

Each row has three anchors (lo, mid, hi). The value maps linearly to a score in
[-1, 1] (lo -> -1, mid -> 0, hi -> +1, clipped), which is mapped to a color.

* **Anchors:** `history` = p10/p50/p90 of the row's own trailing 5 years of values, as of
  the newest displayed date (falls back to `window` if fewer than 60 observations);
  `window` = min/median/max of the displayed values (used for price levels, where history
  is trending); `fixed` = explicit thresholds (correlations, probabilities, changes).
* **Modes** (`config/settings.yaml -> colors.mode`):
  * `directional` (default): green = favorable / red = unfavorable for risk assets, per
    each row's configured `direction` (`up_good`, `down_good`); `neutral` rows use
    blue (low) / orange (high), with no good/bad meaning. Directions are judgments,
    documented per row in the data dictionary. A high value is never assumed good or bad
    without a direction.
  * `percentile`: every row red (low) -> green (high) by its own history. Mechanical,
    no economic judgment.
  * `neutral`: every row blue (below median) -> orange (above median), intensity = distance.
* The PNG and the HTML dashboard use identical anchors and cell colors.
* Missing values are neutral grey **N/A** (never zero). Stale values carry a dagger (†)
  and italics. A small corner triangle marks daily rows whose value for that date was not
  yet published, so the previous observation is shown.

## 7. Freshness and quality

Staleness thresholds (calendar days between column date and observation date):
daily 4 (EIA daily spot prices 6; Fed H.10 dollar index 10), weekly 13, monthly 45,
snapshot 4. Beyond `max_age_days` (14 / 35 / 100 / 10) the cell shows N/A.

The quality report's `status` is one of OK, STALE, FAILED, NO_DATA or UNAVAILABLE.
`flags` can include FETCH_ERROR, SUSPECT (latest change > 10 robust sigmas; the value is
shown, not altered), LOW_COVERAGE, MARKET_CLOSED, HISTORY_NOT_PIT, SNAPSHOT_ONLY and
ARCHIVE_HISTORY.

## 8. Prediction markets

Every row is one contract on one platform (config/markets.yaml), and similar contracts
are never merged across platforms. The *Source Metadata* sheet stores each market's
identifier, question, full resolution rules, probability definition, status and result.
* Kalshi: daily candle close of the last traded YES price; if there was no trade, the
  closing bid/ask midpoint. Today's value is the live last price until the daily candle
  exists.
* Polymarket: the last CLOB price-history point of each US/Eastern day for the outcome
  token.
* Once a market closes or resolves, price requests stop. The history is kept and the row
  label shows its status.
* **Compute prices** (`providers/compute_curve.py`): since November 22, 2026 Polymarket lists,
  for the H100, H200, B200 and B300, one event per contract month out to December 2028. Each
  is a ladder of "Above $X" markets settling on that month's average of Ornn's OCPI index
  for the chip. Each ladder's Yes prices are read as P(average > strike), made non-increasing
  in the strike, and interpolated linearly between strikes. The **PIRP** (Polymarket-implied
  Rental Price) is the mean of that distribution's 20th to 80th percentiles. Polymarket
  publishes no formula: this one matched polymarket.com/compute to the cent for 31 of 32
  chip-months on Nov 26, 2026, and the other was 1 cent off. Its "Likely range" is the 25th
  to 75th percentile. A row holds a constant horizon, the PIRP 12 months after the run date,
  interpolated between the two contract months around it, each placed mid-month. A second row
  compares that with the chip's current Ornn index (`pct_diff`). Each run stores a snapshot
  from current prices (the observation's meta keeps every month's PIRP and likely range). On
  a row's first run the days before are rebuilt once from each market's CLOB price history
  (last point of each US/Eastern day), leaving out each market's opening run at the seeded
  50 cents, so the launch day (November 22, 2026) has no value.

## 9. Snapshot-only sources

GPU rental (Vast.ai) and LLM token prices (OpenRouter) expose only current advertised
prices, so one observation is stored per run date.

* **LLM prices:** the Internet Archive's Wayback Machine holds near-daily captures of the
  same endpoint (`https://openrouter.ai/api/v1/models`). Each run fills any past day that
  is missing from the database with that day's last archived capture (US/Eastern date),
  tagged `source = Internet Archive snapshot` plus the capture timestamp. These are real
  historical observations of the same data. Today's price is never copied backwards. Days
  without a capture, and days before a model was listed, stay N/A. The quality report
  flags these rows `ARCHIVE_HISTORY`.
* **GPU prices:** the Vast.ai marketplace median was replaced by the **Ornn Compute Price
  Index (OCPI)**. It settles a daily rental price from executed trades at 4 pm ET, and its
  free public tier serves a trailing 3 months of daily history for H100 SXM, A100 SXM4, H200,
  B200 and B300. The **Ornn Token Price Index (OTPI)** gives a daily effective $/M-token price per
  lab. Data older than 3 months exists only because this project stores each day.
* The Vast.ai provider is still in the code base (disabled in config). Its median rests on
  about 20 asking prices, so it is less reliable than the OCPI.

## 10. Valuation and earnings (bottom-up proxies)

**Forward P/E and forward EPS growth** (`providers/consensus.py`): for every current
constituent, Yahoo Finance's EPS-trend table supplies the consensus for the current fiscal
year (FY1) and the next (FY2). Share classes are de-duplicated by company. For each company:
`NTM EPS = w*FY1 + (1-w)*FY2`, where `w` is the share of FY1 still ahead of the date, and
`shares = market cap / price`. At index level, forward P/E = sum of market caps / sum of
(shares x NTM EPS), with negative earnings included, and forward growth = sum(shares x FY2) /
sum(shares x FY1) - 1. The summary `epsCurrentYear` field is not used because it is stale for
some large companies. History: Yahoo also reports the consensus for the same fiscal years 7,
30, 60 and 90 days ago, so on the first run those four points are computed with the actual
closes on those dates. After that, one value is stored per session. In the one public cross-
check found (MacroMicro, 19.5x on 2026-08-03), the level agrees within about 0.5 turns.

**Trailing 12-month earnings growth** (`providers/sec_earnings.py`): SEC XBRL frames give every
filer's quarterly `NetIncomeLoss`, falling back to `ProfitLoss`, per calendar quarter.
Constituent CIKs come from Wikipedia's constituents table. A missing Q4 is derived as annual
minus Q1-Q3. For each quarter, the matched sample is the constituents with all 8 quarters of
filings (about 80% of the index), and growth = TTM / TTM a year earlier - 1. A quarter is shown
50 days after it ends, and only once 70% of constituents are in the sample. This measures GAAP
dollars, not per-share operating EPS, so mark-to-market gains (e.g. 2026 venture stakes at
mega-cap tech companies) can push it well above consensus "operating" growth. Restated filings
and today's membership make the history non-point-in-time.
