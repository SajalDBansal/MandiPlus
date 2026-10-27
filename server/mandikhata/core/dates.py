"""Business dates (India time) and date ranges — mirrors web/src/lib/range.ts."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from .config import settings

IST = ZoneInfo("Asia/Kolkata")


def now() -> datetime:
    return datetime.now(timezone.utc)


def today() -> date:
    """The business day. DEMO_TODAY pins it so seeded demo data stays 'today'."""
    return settings().demo_today or datetime.now(IST).date()


def now_on_business_day() -> datetime:
    """Current IST clock time on the business day (equal to now() unless DEMO_TODAY is set)."""
    n = datetime.now(IST)
    d = today()
    return datetime.combine(d, n.time(), IST) if d != n.date() else n


def iso_day(value: datetime | date | str) -> date:
    if isinstance(value, datetime):
        return value.astimezone(IST).date()
    if isinstance(value, date):
        return value
    return iso_day(parse_ts(value))


def parse_ts(value: str) -> datetime:
    if len(value) == 10:
        return datetime.combine(date.fromisoformat(value), time(), IST)
    dt = datetime.fromisoformat(value)
    return dt if dt.tzinfo else dt.replace(tzinfo=IST)


def day_start(d: date) -> datetime:
    return datetime.combine(d, time(), IST)


def add_days(d: date, n: int) -> date:
    return d + timedelta(days=n)


def days_between(a: date, b: date) -> int:
    return (iso_day(b) - iso_day(a)).days


@dataclass(frozen=True)
class Span:
    """Inclusive range of business days."""

    start: date
    end: date
    preset: str = "custom"

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1

    def contains(self, value) -> bool:
        d = iso_day(value)
        return self.start <= d <= self.end

    def bounds(self) -> tuple[datetime, datetime]:
        """[start 00:00 IST, end+1 00:00 IST) for SQL range filters."""
        return day_start(self.start), day_start(self.end + timedelta(days=1))

    def label(self) -> str:
        if self.start == self.end:
            return self.start.strftime("%d %b %Y")
        return f"{self.start.strftime('%d %b')} – {self.end.strftime('%d %b %Y')}"

    def as_dict(self) -> dict:
        return {"from": self.start.isoformat(), "to": self.end.isoformat(), "preset": self.preset, "label": self.label()}


PRESETS = ("today", "yesterday", "7d", "30d", "month", "lastMonth", "fy", "all")


def _month_start(d: date) -> date:
    return d.replace(day=1)


def preset(name: str, ref: date | None = None, earliest: date | None = None) -> Span:
    t = ref or today()
    if name == "today":
        return Span(t, t, name)
    if name == "yesterday":
        y = t - timedelta(days=1)
        return Span(y, y, name)
    if name == "7d":
        return Span(t - timedelta(days=6), t, name)
    if name == "30d":
        return Span(t - timedelta(days=29), t, name)
    if name == "month":
        return Span(_month_start(t), t, name)
    if name == "lastMonth":
        end = _month_start(t) - timedelta(days=1)
        return Span(_month_start(end), end, name)
    if name == "fy":
        return Span(date(t.year if t.month >= 4 else t.year - 1, 4, 1), t, name)
    if name == "all":
        return Span(earliest if earliest and earliest < t else t, t, name)
    raise ValueError(f"unknown range {name}")


def span_from_query(range_: str | None, from_: str | None, to: str | None, default: str = "today", earliest: date | None = None) -> Span:
    """?range=7d  or  ?from=2026-11-01&to=2026-11-21  (same as the web app's URLs)."""
    if range_:
        return preset(range_, earliest=earliest)
    if from_ and to:
        a, b = date.fromisoformat(from_), date.fromisoformat(to)
        t = today()
        a, b = min(a, b), max(a, b)
        return Span(min(a, t), min(b, t), "custom")
    return preset(default, earliest=earliest)


# ------------------------------------------------------------------ spoken periods
_SPEECH = [
    (r"\b(pichle|pichhle|last|previous)\s+(mahine|month)\b", "lastMonth"),
    (r"\b(is|iss|this)\s+(mahine|month)\b", "month"),
    (r"\b(30|tees)\s*(din|days)\b", "30d"),
    (r"\b(pichle|last|is|iss|this)\s+(hafte|hafta|week)\b|\b(7|saat)\s*(din|days)\b", "7d"),
    (r"\b(is|iss|this)\s+(saal|year)\b|\bfinancial year\b|\bfy\b", "fy"),
    (r"\b(kal|yesterday)\b", "yesterday"),
    (r"\b(aaj|today)\b", "today"),
]


def span_from_speech(text: str) -> Span | None:
    """'pichle mahine ka statement' -> last month. None when no period is mentioned."""
    s = f" {text.lower()} "
    for pattern, name in _SPEECH:
        if re.search(pattern, s):
            return preset(name)
    return None
