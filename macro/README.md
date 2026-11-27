# Market Heatmap

An automated daily and weekly market and macro heatmap in the style of Jurrien Timmer's
weekly heat map. It is built only from free, public data and costs $0 per month to run.

> **This copy is AI Pulse's macro monitor** (copied from `~/market-heatmap` on Oct 28, 2026). AI Pulse's
> **Macro** tab draws it from `output/market_heatmap.json`, which every run also writes. Refresh and import
> from `ai-pulse-dashboard/` with `npm run macro:refresh`. Setup, keys, what stays out of Git and the
> scheduling proposal are in `../README.md` ("Macro"). Here, run the CLI as
> `MH_ROOT="$PWD" PYTHONPATH="$PWD/src" .venv/bin/python -m market_heatmap.cli <command>`: `.venv` is a
> link to `~/market-heatmap/.venv`, whose `market-heatmap` script would run that copy's code.

* **95 indicator rows** in 6 sections (Equities, Artificial Intelligence, Energy &
  Geopolitics, Rates & Credit, Macro & Liquidity, Politics & Prediction Markets). **92 have live
  data** (78 EXACT_OR_CLOSE, 14 PROXY). 3 are marked **UNAVAILABLE** (CNN Fear & Greed, France
  CDS, Oracle CDS): no free, compliant source exists, and they are never filled with
  invented values.
* Outputs:
  * `output/market_heatmap.html`: an interactive dashboard in one self-contained file
    (Daily / Weekly / Data quality / Sources tabs; every session and week since
    `display.dashboard_start` (default Jan 1 2026) with month markers and YTD/6M/3M/1M/Newest jump
    buttons; dates read left to right with the newest day on the far right; the date header and indicator column stay frozen while you scroll; hover a cell for
    its true observation date, source
    and method; filter rows; collapse sections). It works offline.
  * `output/market_heatmap.xlsx`: Excel snapshot of the dashboard (Daily, Weekly, Data Quality sheets;
    same colours, frozen panes, real numbers). The dashboard's **Download Excel** button opens it.
  * `output/market_heatmap.json`: the same dashboard as data, for AI Pulse's Macro tab.
  * `output/market_heatmap_daily.png` (last 20 sessions) and
    `output/market_heatmap_weekly.png` (last 17 completed weeks).
  * `output/data_quality_report.csv`.
* Durable history: `data/history/**.csv` (append-safe, with revision vintages; kept on this Mac,
  not in Git). SQLite (`data/market_heatmap.db`) is the working database and is rebuilt from the
  CSVs automatically.

See [docs/methodology.md](docs/methodology.md) for the calculations, alignment and
coloring, and [docs/data_dictionary.md](docs/data_dictionary.md) for one entry per metric
(source, endpoint, units, frequency, terms, classification).

## Quick start (macOS)

```bash
cd market-heatmap
python3.11 -m venv .venv
.venv/bin/pip install -e ".[dev]"
.venv/bin/market-heatmap setup      # folders, .env from .env.example, DB from the CSV store
.venv/bin/market-heatmap backfill   # first run only: ~6 yrs of history (~1 min)
open output/market_heatmap.html
```

Daily use (run from the project folder):

```bash
.venv/bin/market-heatmap update     # incremental fetch + recompute + render + validate (~30 s)
```

```bash
open output/market_heatmap.html
```

| Command | What it does |
|---|---|
| `market-heatmap setup` | create folders and `.env`, initialise the DB from `data/history/` |
| `market-heatmap backfill` | full re-download (6 yrs; breadth 2 yrs + 200-day warm-up), compute, render, validate |
| `market-heatmap update` | incremental download (21-day overlap catches revisions), compute, render, validate |
| `market-heatmap render` | recompute and redraw from stored data only (no network) |
| `market-heatmap validate` | DB integrity + output checks; exits non-zero on failure |
| `market-heatmap docs` | regenerate `docs/data_dictionary.md` from the config |
| `market-heatmap status` | stored series, date ranges, last fetch errors |
| `market-heatmap markets "fed december"` | search Polymarket ids; `--kalshi-series KXFEDDECISION` lists Kalshi tickers |

Options: `--only fred,eia` limits providers; `--no-render` skips outputs; `-v` gives debug logs.
Logs: `logs/market_heatmap.jsonl` (structured JSON, API keys redacted).

### Run automatically on your Mac

The LaunchAgent `com.market-heatmap.update` runs this copy through AI Pulse (`npm run macro:refresh`,
weekdays 18:45 local time); see `../README.md` ("Macro"). Don't run `scripts/install_launchd.sh` here: it
would repoint that agent at `.venv/bin/market-heatmap`, which runs `~/market-heatmap`'s code while the venv
is linked, and AI Pulse would stop being updated.

```bash
scripts/install_launchd.sh          # weekdays 18:45 local time (assumes the Mac is on US Eastern)
scripts/install_launchd.sh 15 45    # e.g. a Mac on Pacific time
scripts/install_launchd.sh --uninstall
```

## API keys (all optional)

The pipeline runs **without any keys**: FRED data comes from the public
`fredgraph.csv` download and EIA data from EIA's official history spreadsheets. The free
keys switch to the official JSON APIs:

* `FRED_API_KEY`: https://fredaccount.stlouisfed.org/apikeys
* `EIA_API_KEY`: https://www.eia.gov/opendata/register.php

Locally, put them in `.env`, which is git-ignored. On GitHub, add them as Actions secrets
with the same names. Note: the API code paths are tested with documented-format fixtures
only, because no keys were available while building this.

## GitHub Actions deployment

Not used in this copy: the workflow (`.github/workflows/daily_update.yml` in `~/market-heatmap`) was left
out, because GitHub only runs workflows at a repository's root, and the history stays out of Git here.

## Configuration

* `config/indicators.yaml` defines providers, raw series, Yahoo tickers, baskets and
  heatmap rows (order, label, transform, units, format, color direction and scale,
  classification, method).
* Each row may also carry `why:` (why it matters: what a reading implies) and `define:` (a plain definition when `method:`
  is only a series code). Neither changes the calculation; they reach AI Pulse's Documentation tab and hover notes
  through `output/market_heatmap.json`, and `tests/test_pipeline_outputs.py` requires a `why:` on every row.
* `config/markets.yaml` lists prediction-market contracts. Each entry has a platform,
  market id and outcome. When an event is over, replace its id; nothing is hardcoded.
* `config/settings.yaml` holds display sizes, column order (`display.latest_on: right | left`), color mode (`directional` | `percentile` |
  `neutral`), staleness thresholds, HTTP retry policy, backfill depth and breadth
  coverage limits.

Add an indicator: add the raw series (if new) and a row under `indicators:`, then run
`market-heatmap update && market-heatmap docs`. The config is validated at load time:
unknown series, sections or baskets fail fast.

## Project layout

```
config/            indicators.yaml, markets.yaml, settings.yaml
src/market_heatmap/
  cli.py pipeline.py config.py database.py store.py http.py calendar.py
  indicators.py grid.py coloring.py quality.py formatting.py validate.py docs.py
  providers/       fred eia equities(yahoo) breadth futures nyfed clevelandfed snapshots kalshi polymarket
  calculations/    technicals correlations statistics transforms
  rendering/       heatmap.py (PNG) html.py (dashboard) json_export.py (AI Pulse) excel_snapshot.py
data/history/      durable CSV store (local, git-ignored)
output/            generated files (git-ignored)
docs/              data_dictionary.md (generated), methodology.md
tests/             pytest suite + fixtures (see tests/fixtures/README.md for provenance)
scripts/           install_launchd.sh
```

## Tests

```bash
.venv/bin/pytest                      # offline: parsers (real saved responses), calculations, calendar, DB, outputs
MH_LIVE_TESTS=1 .venv/bin/pytest tests/test_live.py   # live smoke test of each provider
```

## Known limitations

* **Yahoo Finance** (yfinance) is unofficial. If Yahoo changes its API the Yahoo rows go
  stale (flagged) while all other sources keep working. Breadth needs about 500 tickers
  per run (about 15 s).
* **Backfilled history is not point-in-time** (revised data, today's S&P 500 members).
  Daily collection from now on is.
* **ICE BofA OAS** on FRED covers a rolling ~3 years only. Stored history is kept as it
  rolls off FRED.
* **WTI M1-M2 spread:** EIA discontinued NYMEX futures prices in 2024 and Yahoo drops
  expired contracts, so the history starts about 4 weeks back and accumulates from here.
* **GPU rental indices** come from Ornn's free public tier (trailing 3 months). Older history
  is kept only because this project stores each day. Ornn's terms require a license to
  redistribute, so keep the repo and outputs private.
* **GPU rental forward curve** comes from Polymarket's compute markets (H100, H200, B200, B300),
  which settle on Ornn's indices. The rows show the market's implied price 12 months ahead and
  its gap to today's index. Each run stores that day's value from current prices. The first
  run rebuilt November 23-25 from each market's price history (November 22, launch day, had
  only seeded opening prices).
* **Forward P/E and forward EPS growth** are built bottom-up from Yahoo consensus estimates
  (about 1 minute per run). The history before the first run is limited to Yahoo's
  7/30/60/90-day-ago consensus points.
* **Trailing earnings growth** uses GAAP net income from SEC filings (aggregate dollars,
  current constituents), so large one-off gains can push it above operating-EPS growth.
* **LLM list prices** before the first run are filled from Internet Archive captures of the
  same OpenRouter endpoint.
  The Vast.ai median uses about 20 offers.
* Prediction-market contracts must be updated in `config/markets.yaml` after the
  Nov 2026 midterms and the Dec 2026 FOMC resolve.

Personal research tool. Not investment advice. Respect each source's terms (see the
*Source Metadata* sheet).
