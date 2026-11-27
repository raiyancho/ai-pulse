"""Trading calendar: weekends, exchange holidays, early closes, weekly column selection."""

from datetime import date

from conftest import ny

from market_heatmap.calendar import daily_columns, last_completed_session, session_close, weekly_columns
from market_heatmap.providers.futures import cl_last_trade_date, contract_ticker, front_contracts


def test_last_completed_session_respects_close_time():
    assert last_completed_session(ny(2026, 10, 16, 15, 0)) == date(2026, 10, 15)  # before 4pm
    assert last_completed_session(ny(2026, 10, 16, 18, 40)) == date(2026, 10, 16)  # scheduled run time
    assert last_completed_session(ny(2026, 10, 17, 12, 0)) == date(2026, 10, 16)  # Saturday
    assert last_completed_session(ny(2026, 10, 19, 9, 0)) == date(2026, 10, 16)  # Monday pre-open


def test_early_close_day_after_thanksgiving():
    close = session_close(date(2026, 11, 27))
    assert (close.hour, close.minute) == (18, 0)  # 13:00 ET expressed in UTC
    assert last_completed_session(ny(2026, 11, 27, 14, 0)) == date(2026, 11, 27)


def test_daily_columns_skip_weekends_and_holidays():
    cols = daily_columns(20, date(2026, 10, 16))
    assert len(cols) == 20 and cols[0] == date(2026, 10, 16)
    assert all(d.weekday() < 5 for d in cols)
    assert cols == sorted(cols, reverse=True)
    july = daily_columns(5, date(2026, 7, 7))
    assert date(2026, 7, 3) not in july  # Independence Day observed (Fri)


def test_weekly_columns_use_last_session_of_holiday_weeks():
    cols = weekly_columns(17, date(2026, 10, 16))
    assert len(cols) == 17 and cols[0] == date(2026, 10, 16)
    assert date(2026, 7, 2) in cols  # Fri 7/3 holiday -> Thursday
    good_friday = weekly_columns(3, date(2026, 4, 10))
    assert date(2026, 4, 2) in good_friday  # Good Friday 2026-04-03
    xmas = weekly_columns(2, date(2026, 12, 31))
    assert date(2026, 12, 24) in xmas  # Fri 12/25 holiday


def test_incomplete_week_is_excluded():
    # Wednesday: the current week is not complete, latest weekly column is last Friday
    assert weekly_columns(3, date(2026, 10, 14))[0] == date(2026, 10, 9)


def test_wti_contract_roll_rule():
    assert cl_last_trade_date(2026, 11) == date(2026, 10, 20)  # 25th is a Sunday -> 4 business days before
    assert cl_last_trade_date(2026, 12) == date(2026, 11, 20)  # 25th is a Wednesday -> 3 business days before
    assert cl_last_trade_date(2027, 1) == date(2026, 12, 21)  # 25th is Christmas
    assert front_contracts(date(2026, 10, 16)) == [(2026, 11), (2026, 12)]
    assert front_contracts(date(2026, 10, 21)) == [(2026, 12), (2027, 1)]
    assert contract_ticker(2026, 11) == "CLX26.NYM"
