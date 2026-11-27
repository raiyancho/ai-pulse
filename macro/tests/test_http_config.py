"""HTTP retry/backoff/redaction, configuration validation and docs generation."""

import pytest
import requests

from market_heatmap.config import load_config
from market_heatmap.docs import generate_data_dictionary
from market_heatmap.http import HttpClient, HttpError
from market_heatmap.logging_utils import redact


class FakeResp:
    def __init__(self, status, body=b"{}", headers=None, url="https://x.test/a?api_key=SECRET123"):
        self.status_code = status
        self.content = body
        self.text = body.decode()
        self.headers = headers or {}
        self.url = url


class FakeSession:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = 0

    def request(self, *a, **kw):
        self.calls += 1
        r = self.responses.pop(0)
        if isinstance(r, Exception):
            raise r
        return r


def client(responses):
    sleeps = []
    c = HttpClient(max_retries=3, backoff_base=0.01, min_interval=0, sleep=sleeps.append)
    c.session = FakeSession(responses)
    return c, sleeps


def test_retries_then_succeeds():
    c, sleeps = client([requests.Timeout("t"), FakeResp(503), FakeResp(200, b'{"ok": 1}')])
    assert c.get_json("https://x.test/a") == {"ok": 1}
    assert c.session.calls == 3 and len(sleeps) == 2 and sleeps[1] > sleeps[0]  # exponential backoff


def test_retry_after_header_respected():
    c, sleeps = client([FakeResp(429, headers={"Retry-After": "7"}), FakeResp(200, b"[]")])
    c.get_json("https://x.test/a")
    assert sleeps[0] >= 7


def test_non_retryable_status_fails_fast_and_redacts():
    c, _ = client([FakeResp(404, b"not found")])
    with pytest.raises(HttpError) as ei:
        c.get("https://x.test/a", params={"api_key": "SECRET123"})
    assert c.session.calls == 1
    assert "SECRET123" not in str(ei.value)


def test_gives_up_after_max_retries():
    c, _ = client([FakeResp(500)] * 4)
    with pytest.raises(HttpError):
        c.get("https://x.test/a")
    assert c.session.calls == 4


def test_invalid_json_is_an_error():
    c, _ = client([FakeResp(200, b"<html>")])
    with pytest.raises(HttpError):
        c.get_json("https://x.test/a")


def test_redact_patterns(monkeypatch):
    monkeypatch.setenv("FRED_API_KEY", "abcdef123456")
    assert "abcdef123456" not in redact("GET https://api/x?series_id=A&api_key=abcdef123456&x=1")
    assert "abcdef123456" not in redact("token abcdef123456 leaked")


def test_config_loads_and_resolves(project):
    cfg = load_config(project)
    assert len(cfg.indicators) >= 60
    assert [i.section for i in cfg.indicators][0] == "Equities"
    unavailable = {i.id for i in cfg.indicators if i.is_unavailable}
    assert unavailable == {"cnn_fear_greed", "orcl_cds", "france_cds"}
    assert cfg.indicator("crude_stocks").frequency == "weekly"
    assert cfg.series["eia:WCESTUS1"].release_lag_days == 5


def test_config_rejects_unknown_input(project):
    p = project / "config" / "indicators.yaml"
    p.write_text(p.read_text().replace('inputs: {x: "fred:DGS10"}', 'inputs: {x: "fred:NOPE"}', 1))
    with pytest.raises(ValueError, match="unknown input series"):
        load_config(project)


def test_data_dictionary_covers_every_indicator(cfg):
    md = generate_data_dictionary(cfg)
    for ind in cfg.indicators:
        assert f"`{ind.id}`" in md
    assert "UNAVAILABLE" in md and "PROXY" in md
