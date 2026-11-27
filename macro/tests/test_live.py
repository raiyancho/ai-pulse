"""Optional live smoke tests against the real endpoints. Run with:  MH_LIVE_TESTS=1 pytest tests/test_live.py"""

import os
from datetime import date, timedelta

import pytest

pytestmark = pytest.mark.skipif(os.environ.get("MH_LIVE_TESTS") != "1", reason="live tests disabled (set MH_LIVE_TESTS=1)")


@pytest.mark.parametrize("provider", ["fred", "eia", "nyfed", "nyfed_acm", "clevfed", "ornn", "computed_sec", "openrouter",
                                      "kalshi", "polymarket", "polymarket_compute"])
def test_provider_live(cfg, provider):
    from market_heatmap.database import Database
    from market_heatmap.http import HttpClient
    from market_heatmap.providers import PROVIDERS
    from market_heatmap.providers.base import FetchContext

    db = Database(":memory:")
    today = date.today()
    ctx = FetchContext(start=today - timedelta(days=30), end=today, today=today, full=False)
    if provider == "computed_sec":
        ctx.start = today - timedelta(days=4000)
    results = PROVIDERS[provider](cfg, HttpClient.from_settings(cfg.settings), db).fetch(ctx)
    assert results
    failures = {r.series_key: r.error for r in results if not r.ok}
    assert not failures, failures
