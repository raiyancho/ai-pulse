"""U.S. trading calendar helpers (NYSE sessions, holidays, early closes).

All "today" logic is in America/New_York. Daily heatmap columns are the last N
completed NYSE sessions; weekly columns are the last session of each of the
last N *completed* trading weeks (Friday, or Thursday etc. in holiday weeks).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from functools import lru_cache
from zoneinfo import ZoneInfo

import pandas as pd

NY = ZoneInfo("America/New_York")


@lru_cache(maxsize=4)
def _calendar(name: str = "XNYS"):
    import exchange_calendars as xcals

    return xcals.get_calendar(name, start="2000-01-01", end=(date.today() + timedelta(days=400)).isoformat())


def now_ny() -> datetime:
    return datetime.now(tz=NY)


def today_ny(now: datetime | None = None) -> date:
    return (now or now_ny()).astimezone(NY).date()


def sessions_between(start: date, end: date, cal_name: str = "XNYS") -> list[date]:
    cal = _calendar(cal_name)
    s = cal.sessions_in_range(pd.Timestamp(start), pd.Timestamp(end))
    return [d.date() for d in s]


def is_session(d: date, cal_name: str = "XNYS") -> bool:
    return _calendar(cal_name).is_session(pd.Timestamp(d))


def session_close(d: date, cal_name: str = "XNYS") -> datetime:
    """Scheduled close (handles 1pm early closes) as an aware datetime."""
    ts = _calendar(cal_name).session_close(pd.Timestamp(d))
    return ts.to_pydatetime()


def last_completed_session(now: datetime | None = None, cal_name: str = "XNYS") -> date:
    """Most recent NYSE session whose scheduled close has passed at `now`."""
    now = now or now_ny()
    d = today_ny(now)
    for _ in range(15):
        if is_session(d, cal_name) and session_close(d, cal_name) <= now:
            return d
        d -= timedelta(days=1)
    raise RuntimeError("no completed session found in 15 days")


def daily_columns(n: int, asof_session: date, cal_name: str = "XNYS") -> list[date]:
    """Last n sessions up to and including asof_session, newest first."""
    sess = sessions_between(asof_session - timedelta(days=n * 2 + 20), asof_session, cal_name)
    return list(reversed(sess[-n:]))


def daily_columns_since(start: date, asof_session: date, cal_name: str = "XNYS") -> list[date]:
    """All sessions from start to asof_session, newest first."""
    return list(reversed(sessions_between(start, asof_session, cal_name)))


def weekly_columns_since(start: date, asof_session: date, cal_name: str = "XNYS") -> list[date]:
    """Last session of every completed trading week ending on/after start, newest first."""
    return [d for d in weekly_columns(200, asof_session, cal_name) if d >= start]


def week_last_sessions(start: date, end: date, cal_name: str = "XNYS") -> list[date]:
    """Last scheduled session of each Mon-Sun week intersecting [start, end] (may lie after `end`)."""
    sess = sessions_between(start - timedelta(days=7), end + timedelta(days=10), cal_name)
    if not sess:
        return []
    s = pd.Series(pd.to_datetime(sess), index=pd.to_datetime(sess))
    weeks = s.groupby(s.index.to_period("W-SUN")).max()
    return [ts.date() for ts in weeks]


def weekly_columns(n: int, asof_session: date, cal_name: str = "XNYS") -> list[date]:
    """Last session of each of the last n completed trading weeks, newest first.

    A week is complete when its last scheduled session <= asof_session.
    """
    lasts = week_last_sessions(asof_session - timedelta(days=7 * n + 21), asof_session, cal_name)
    done = [d for d in lasts if d <= asof_session]
    return list(reversed(done[-n:]))
