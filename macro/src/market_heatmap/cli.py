"""Command-line interface.

  market-heatmap setup      create folders/.env, initialise the database from the CSV store
  market-heatmap backfill   full history download (6 yrs; breadth 2 yrs) + compute + render
  market-heatmap update     incremental download + compute + render (what the scheduler runs)
  market-heatmap render     recompute indicators and regenerate outputs from stored data (offline)
  market-heatmap validate   check database integrity and outputs; non-zero exit on failure
  market-heatmap docs       regenerate docs/data_dictionary.md from the registry
  market-heatmap status     print stored series / last fetch status
  market-heatmap markets    search Polymarket / list Kalshi events to find ids for config/markets.yaml
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys

from dotenv import load_dotenv

from .config import load_config
from .logging_utils import get_logger, setup_logging

log = get_logger("cli")


def _pipeline(cfg, args):
    from .pipeline import Pipeline

    return Pipeline(cfg)


def cmd_setup(cfg, args) -> int:
    for name in ("data_dir", "history_dir", "cache_dir", "output_dir", "log_dir"):
        cfg.path(name).mkdir(parents=True, exist_ok=True)
    env = cfg.root / ".env"
    if not env.exists() and (cfg.root / ".env.example").exists():
        shutil.copy(cfg.root / ".env.example", env)
        print(f"created {env} (all keys optional - edit to add FRED/EIA keys)")
    from .database import Database
    from .store import import_store

    db = Database(cfg.db_path)
    db.register_series(cfg.series.values())
    res = import_store(db, cfg.path("history_dir"))
    import os

    print(f"database: {cfg.db_path} ({res['series']} series / {res['rows']} rows loaded from CSV store)")
    print(f"FRED_API_KEY: {'set' if os.environ.get('FRED_API_KEY') else 'not set (keyless FRED CSV will be used)'}")
    print(f"EIA_API_KEY:  {'set' if os.environ.get('EIA_API_KEY') else 'not set (EIA history spreadsheets will be used)'}")
    print(f"{len(cfg.indicators)} indicators configured ({sum(i.is_unavailable for i in cfg.indicators)} marked UNAVAILABLE), "
          f"{len(cfg.series)} raw series, {len(cfg.markets)} prediction markets")
    return 0


def _run(cfg, args, command: str, full: bool) -> int:
    from .pipeline import Pipeline, run_lock
    from .validate import validate_outputs

    with run_lock(cfg.path("data_dir") / ".run.lock"):
        p = Pipeline(cfg)
        only = args.only.split(",") if getattr(args, "only", None) else None
        res = p.run(command, full=full, render=not args.no_render, only=only)
        print(json.dumps(res, indent=2, default=str))
        if args.no_render:
            return 0
        ok, msgs = validate_outputs(cfg, p.db)
        print("\n".join(msgs))
        return 0 if ok else 2


def cmd_backfill(cfg, args) -> int:
    return _run(cfg, args, "backfill", full=True)


def cmd_update(cfg, args) -> int:
    return _run(cfg, args, "update", full=False)


def cmd_render(cfg, args) -> int:
    from .pipeline import Pipeline

    p = Pipeline(cfg)
    if p.db.conn.execute("SELECT COUNT(*) FROM observations").fetchone()[0] == 0:
        p.hydrate()
    paths = p.render()
    for k, v in paths.items():
        print(f"{k:8s} {v}")
    return 0


def cmd_validate(cfg, args) -> int:
    from .database import Database
    from .validate import validate_outputs

    ok, msgs = validate_outputs(cfg, Database(cfg.db_path))
    print("\n".join(msgs))
    print("VALIDATION " + ("PASSED" if ok else "FAILED"))
    return 0 if ok else 2


def cmd_docs(cfg, args) -> int:
    from .docs import write_data_dictionary

    print(write_data_dictionary(cfg))
    return 0


def cmd_status(cfg, args) -> int:
    import pandas as pd

    from .database import Database

    db = Database(cfg.db_path)
    s = db.series_summary()
    with pd.option_context("display.max_rows", 500, "display.width", 200, "display.max_colwidth", 40):
        print(s[["series_key", "n_rows", "first_obs", "last_obs", "n_revisions"]].to_string(index=False))
    for k in s["series_key"]:
        lf = db.last_fetch(k)
        if lf and lf["status"] not in ("ok",):
            print(f"  last fetch {k}: {lf['status']} {lf['error']}")
    return 0


def cmd_markets(cfg, args) -> int:
    from .http import HttpClient

    http = HttpClient.from_settings(cfg.settings)
    if args.kalshi_series:
        d = http.get_json("https://api.elections.kalshi.com/trade-api/v2/events",
                          params={"series_ticker": args.kalshi_series, "status": "open", "with_nested_markets": "true"})
        for e in d.get("events", []):
            print(f"[kalshi] event {e.get('event_ticker')}: {e.get('title')} ({e.get('sub_title')})")
            for m in e.get("markets", []):
                print(f"    market_id={m.get('ticker')} series_ticker={args.kalshi_series} yes={m.get('yes_sub_title')} "
                      f"last={m.get('last_price_dollars')} status={m.get('status')}")
    if args.query:
        d = http.get_json("https://gamma-api.polymarket.com/public-search", params={"q": args.query, "limit_per_type": 10})
        for e in d.get("events", []):
            if e.get("closed"):
                continue
            print(f"[polymarket] event {e.get('slug')}: {e.get('title')} (ends {e.get('endDate')})")
            for m in (e.get("markets") or [])[:12]:
                if not m.get("closed"):
                    print(f"    market_id={m.get('id')} outcome=Yes price={m.get('outcomePrices')} q={m.get('question')}")
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="market-heatmap", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--verbose", "-v", action="store_true")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("setup")
    for name in ("backfill", "update"):
        sp = sub.add_parser(name)
        sp.add_argument("--no-render", action="store_true", help="ingest + compute only")
        sp.add_argument("--only", help="comma-separated provider names (e.g. fred,eia)")
    sub.add_parser("render")
    sub.add_parser("validate")
    sub.add_parser("docs")
    sub.add_parser("status")
    mp = sub.add_parser("markets")
    mp.add_argument("query", nargs="?", help="Polymarket free-text search")
    mp.add_argument("--kalshi-series", help="Kalshi series ticker to list (e.g. CONTROLH, KXFEDDECISION)")
    args = ap.parse_args(argv)

    cfg = load_config()
    load_dotenv(cfg.root / ".env", override=False)
    setup_logging(cfg.path("log_dir"), "DEBUG" if args.verbose else "INFO")
    handlers = {"setup": cmd_setup, "backfill": cmd_backfill, "update": cmd_update, "render": cmd_render,
                "validate": cmd_validate, "docs": cmd_docs, "status": cmd_status, "markets": cmd_markets}
    try:
        return handlers[args.cmd](cfg, args)
    except Exception as exc:
        log.exception(f"{args.cmd} failed: {exc}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
