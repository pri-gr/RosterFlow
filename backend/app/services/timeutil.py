"""Date/time helpers shared by the seeder, validation and reports."""
from datetime import date, datetime, time, timedelta


def monday_of(d: date) -> date:
    return d - timedelta(days=d.weekday())


def week_days(week_start: date) -> list[date]:
    return [week_start + timedelta(days=i) for i in range(7)]


def shift_bounds(d: date, start: time, end: time) -> tuple[datetime, datetime]:
    """Absolute start/end of a shift.  end <= start means it finishes the next day."""
    s = datetime.combine(d, start)
    e = datetime.combine(d, end)
    if e <= s:
        e += timedelta(days=1)
    return s, e


def paid_hours(start: time, end: time, break_minutes: int) -> float:
    s, e = shift_bounds(date(2000, 1, 1), start, end)
    return max(0.0, (e - s).total_seconds() / 3600 - break_minutes / 60)


def is_night(start: time, end: time) -> bool:
    """A shift counts as a night shift if it crosses midnight or starts in the 22:00-05:00 window."""
    return end <= start or start.hour >= 22 or start.hour < 5
