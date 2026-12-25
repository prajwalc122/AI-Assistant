"""
app/core/routines_rules.py — Ported from MARK LVIII core/routines/rules.py.

Pure stdlib recurrence calculator using ISO weekday numbers (1 = Monday).
"""
from __future__ import annotations

import calendar
import re
from datetime import datetime, timedelta

ALL_DAYS = [1, 2, 3, 4, 5, 6, 7]


def parse_hhmm(value) -> tuple[int, int]:
    text = str(value or "").strip().replace(".", ":")
    hour, _, minute = text.partition(":")
    try:
        hour, minute = int(hour), int(minute or 0)
    except ValueError:
        raise ValueError(f"'{value}' is not a time of day (HH:MM)") from None
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        raise ValueError(f"'{value}' is not a time of day (HH:MM)")
    return hour, minute


def hhmm(value) -> str:
    return "%02d:%02d" % parse_hhmm(value)


def parse_days(value) -> list[int]:
    if value in (None, "", []):
        return list(ALL_DAYS)
    items = value if isinstance(value, (list, tuple)) else re.split(r"[^\d]+", str(value))
    days = sorted({int(x) for x in items if str(x).strip().isdigit() and 1 <= int(x) <= 7})
    if not days:
        raise ValueError("days are numbers 1-7, where 1 is Monday")
    return days


def next_fire(rule: dict, after: datetime) -> datetime | None:
    """Return the first datetime strictly after `after` when `rule` fires."""
    kind = rule.get("type")
    if kind == "once":
        at = datetime.fromtimestamp(float(rule["at_ts"]), after.tzinfo)
        return at if at > after else None
    days = set(rule.get("days") or ALL_DAYS)
    if kind == "weekly":
        hour, minute = parse_hhmm(rule["time"])
        for i in range(8):
            cand = (after + timedelta(days=i)).replace(hour=hour, minute=minute, second=0, microsecond=0)
            if cand > after and cand.isoweekday() in days:
                return cand
        return None
    if kind == "monthly":
        hour, minute = parse_hhmm(rule["time"])
        want, year, month = int(rule["day"]), after.year, after.month
        for _ in range(14):
            day = min(want, calendar.monthrange(year, month)[1])
            cand = datetime(year, month, day, hour, minute, tzinfo=after.tzinfo)
            if cand > after:
                return cand
            year, month = (year + 1, 1) if month == 12 else (year, month + 1)
        return None
    if kind == "interval":
        step = max(5, int(rule["minutes"]))
        sh, sm = parse_hhmm(rule.get("start") or "00:00")
        eh, em = parse_hhmm(rule.get("end") or "23:59")
        for i in range(8):
            base = (after + timedelta(days=i)).replace(hour=0, minute=0, second=0, microsecond=0)
            if base.isoweekday() not in days:
                continue
            start, end = base.replace(hour=sh, minute=sm), base.replace(hour=eh, minute=em)
            cand = start
            if after >= start:
                done = int((after - start).total_seconds() // (step * 60)) + 1
                cand = start + timedelta(minutes=step * done)
            if start <= cand <= end and cand > after:
                return cand
        return None
    return None


def describe_rule(rule: dict, tz=None) -> str:
    kind = rule.get("type")
    days = list(rule.get("days") or ALL_DAYS)
    on = "" if days == ALL_DAYS else " on days " + ",".join(map(str, days)) + " (1=Mon)"
    if kind == "once":
        return "once at " + datetime.fromtimestamp(float(rule["at_ts"]), tz).strftime("%Y-%m-%d %H:%M")
    if kind == "weekly":
        return f"at {rule['time']}" + (on or " every day")
    if kind == "monthly":
        return f"on day {rule['day']} of every month at {rule['time']}"
    if kind == "interval":
        return f"every {rule['minutes']} min, {rule.get('start', '00:00')}-{rule.get('end', '23:59')}{on}"
    return str(kind)
