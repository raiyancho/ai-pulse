"""HTTP client with timeouts, retries (exponential backoff + jitter), Retry-After
handling, per-host rate limiting, an optional on-disk TTL cache and response
validation helpers. Secrets never appear in raised errors or logs.
"""

from __future__ import annotations

import hashlib
import json
import random
import threading
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlencode, urlparse

import requests

from .logging_utils import get_logger, redact

log = get_logger("http")

RETRY_STATUS = {408, 425, 429, 500, 502, 503, 504, 520, 522, 524}


class HttpError(RuntimeError):
    def __init__(self, message: str, status: int | None = None, url: str = ""):
        super().__init__(redact(message))
        self.status = status
        self.url = redact(url)


class HttpClient:
    def __init__(self, timeout: float = 45, max_retries: int = 4, backoff_base: float = 1.5,
                 min_interval: float = 0.25, user_agent: str | None = None, cache_dir: Path | None = None,
                 sleep=time.sleep):
        self.timeout = timeout
        self.max_retries = max_retries
        self.backoff_base = backoff_base
        self.min_interval = min_interval
        self.user_agent = user_agent
        self.cache_dir = cache_dir
        self._sleep = sleep
        self._last_call: dict[str, float] = {}
        self._lock = threading.Lock()
        self.session = requests.Session()

    @classmethod
    def from_settings(cls, settings: dict[str, Any], cache_dir: Path | None = None) -> "HttpClient":
        h = settings.get("http", {})
        return cls(timeout=h.get("timeout_seconds", 45), max_retries=h.get("max_retries", 4),
                   backoff_base=h.get("backoff_base_seconds", 1.5), min_interval=h.get("min_interval_seconds", 0.25),
                   user_agent=h.get("user_agent"), cache_dir=cache_dir)

    # ------------------------------------------------------------------ utils
    def _throttle(self, host: str) -> None:
        with self._lock:
            last = self._last_call.get(host, 0.0)
            wait = self.min_interval - (time.monotonic() - last)
            if wait > 0:
                self._sleep(wait)
            self._last_call[host] = time.monotonic()

    def _cache_path(self, url: str, params: dict | None) -> Path | None:
        if not self.cache_dir:
            return None
        key = url + "?" + urlencode(sorted((params or {}).items()))
        return self.cache_dir / "http" / (hashlib.sha256(key.encode()).hexdigest()[:32] + ".bin")

    # ---------------------------------------------------------------- request
    def request(self, method: str, url: str, *, params: dict | None = None, json_body: Any = None,
                headers: dict | None = None, use_default_ua: bool = True, cache_ttl: float | None = None) -> requests.Response:
        """Perform an HTTP request with retries. Returns the final successful Response.

        use_default_ua=False sends the plain python-requests User-Agent (some hosts,
        e.g. FRED's CSV endpoint, stall requests with unrecognised agents).
        """
        cpath = self._cache_path(url, params) if (cache_ttl and method == "GET") else None
        if cpath and cpath.exists() and (time.time() - cpath.stat().st_mtime) < cache_ttl:
            resp = requests.Response()
            resp.status_code = 200
            resp._content = cpath.read_bytes()
            resp.url = url
            return resp

        hdrs = dict(headers or {})
        if use_default_ua and self.user_agent:
            hdrs.setdefault("User-Agent", self.user_agent)
        host = urlparse(url).netloc
        last_err: str = ""
        for attempt in range(self.max_retries + 1):
            self._throttle(host)
            try:
                resp = self.session.request(method, url, params=params, json=json_body, headers=hdrs, timeout=self.timeout)
            except (requests.Timeout, requests.ConnectionError) as exc:
                last_err = f"{type(exc).__name__}: {exc}"
                status = None
            else:
                status = resp.status_code
                if status < 400:
                    if cpath:
                        cpath.parent.mkdir(parents=True, exist_ok=True)
                        cpath.write_bytes(resp.content)
                    return resp
                last_err = f"HTTP {status}: {resp.text[:200]}"
                if status not in RETRY_STATUS:
                    raise HttpError(f"{method} {redact(resp.url)} failed: {last_err}", status=status, url=resp.url)
            if attempt >= self.max_retries:
                break
            delay = self.backoff_base * (2 ** attempt)
            delay += random.uniform(0, 0.25 * delay)  # proportional jitter
            if status == 429 and resp is not None and resp.headers.get("Retry-After", "").isdigit():
                delay = max(delay, float(resp.headers["Retry-After"]))
            log.warning(redact(f"retry {attempt + 1}/{self.max_retries} for {url} after error ({last_err[:120]}); sleeping {delay:.1f}s"))
            self._sleep(min(delay, 60))
        raise HttpError(f"{method} {redact(url)} failed after {self.max_retries + 1} attempts: {last_err}", url=url)

    def get(self, url: str, **kw) -> requests.Response:
        return self.request("GET", url, **kw)

    def get_json(self, url: str, *, expect: type | tuple = (dict, list), **kw) -> Any:
        resp = self.get(url, **kw)
        try:
            data = json.loads(resp.content)
        except ValueError as exc:
            raise HttpError(f"invalid JSON from {redact(url)}: {exc}; body starts {resp.content[:80]!r}", url=url) from exc
        if not isinstance(data, expect):
            raise HttpError(f"unexpected JSON type {type(data).__name__} from {redact(url)}", url=url)
        return data

    def get_bytes(self, url: str, *, min_bytes: int = 1, **kw) -> bytes:
        resp = self.get(url, **kw)
        if len(resp.content) < min_bytes:
            raise HttpError(f"response from {redact(url)} too small ({len(resp.content)} bytes)", url=url)
        return resp.content
