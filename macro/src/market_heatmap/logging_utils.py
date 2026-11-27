"""Structured logging with secret redaction.

Console gets human-readable lines; logs/market_heatmap.jsonl gets one JSON object
per event. API keys are scrubbed from every message (URLs and free text).
"""

from __future__ import annotations

import json
import logging
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

_SECRET_PATTERNS = [
    re.compile(r"(api_key=)[^&\s'\"]+", re.I),
    re.compile(r"(apikey=)[^&\s'\"]+", re.I),
    re.compile(r"(token=)[^&\s'\"]+", re.I),
]


def redact(text: str) -> str:
    text = str(text)
    for pat in _SECRET_PATTERNS:
        text = pat.sub(r"\1***", text)
    for var in ("FRED_API_KEY", "EIA_API_KEY"):
        val = os.environ.get(var)
        if val and len(val) >= 6:
            text = text.replace(val, "***")
    return text


class _RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.msg = redact(record.getMessage())
        record.args = ()
        return True


class _JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "ts": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        extra = getattr(record, "fields", None)
        if extra:
            payload.update({k: redact(v) if isinstance(v, str) else v for k, v in extra.items()})
        if record.exc_info:
            payload["exc"] = redact(self.formatException(record.exc_info))
        return json.dumps(payload, default=str)


_configured = False


def setup_logging(log_dir: Path | None = None, level: str = "INFO") -> None:
    global _configured
    root = logging.getLogger("market_heatmap")
    if _configured:
        return
    root.setLevel(level)
    root.propagate = False
    console = logging.StreamHandler(sys.stderr)
    console.setFormatter(logging.Formatter("%(asctime)s %(levelname)-7s %(name)s: %(message)s", "%H:%M:%S"))
    console.addFilter(_RedactingFilter())
    root.addHandler(console)
    if log_dir is not None:
        log_dir.mkdir(parents=True, exist_ok=True)
        fh = logging.FileHandler(log_dir / "market_heatmap.jsonl")
        fh.setFormatter(_JsonFormatter())
        fh.addFilter(_RedactingFilter())
        root.addHandler(fh)
    # Quiet noisy third-party loggers
    for noisy in ("yfinance", "urllib3", "peewee", "matplotlib"):
        logging.getLogger(noisy).setLevel(logging.CRITICAL)  # failures are captured and reported by our code
    _configured = True


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(f"market_heatmap.{name}")


def log_event(logger: logging.Logger, level: int, msg: str, **fields) -> None:
    logger.log(level, msg + ("" if not fields else " " + " ".join(f"{k}={v}" for k, v in fields.items())),
               extra={"fields": fields})
