from __future__ import annotations

import shutil
from datetime import date, datetime
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture
def fixtures() -> Path:
    return FIXTURES


@pytest.fixture
def project(tmp_path, monkeypatch) -> Path:
    """An isolated project root (copied config, empty data/output) for end-to-end tests."""
    shutil.copytree(ROOT / "config", tmp_path / "config")
    monkeypatch.setenv("MH_ROOT", str(tmp_path))
    monkeypatch.delenv("FRED_API_KEY", raising=False)
    monkeypatch.delenv("EIA_API_KEY", raising=False)
    return tmp_path


@pytest.fixture
def cfg(project):
    from market_heatmap.config import load_config

    return load_config(project)


def bdays(start: str, end: str) -> pd.DatetimeIndex:
    return pd.bdate_range(start, end)


def random_walk(index: pd.DatetimeIndex, start: float = 100.0, vol: float = 0.01, seed: int = 0) -> pd.Series:
    rng = np.random.default_rng(seed)
    rets = rng.normal(0, vol, len(index))
    return pd.Series(start * np.exp(np.cumsum(rets)), index=index)


def ny(y, m, d, hh=19, mm=0):
    from market_heatmap.calendar import NY

    return datetime(y, m, d, hh, mm, tzinfo=NY)


__all__ = ["bdays", "random_walk", "ny", "date"]
