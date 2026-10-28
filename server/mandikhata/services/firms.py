"""Firm profile, settings and the per-firm recurring jobs that follow from them."""

from __future__ import annotations

import copy
from datetime import date, datetime, time, timedelta

from ..core import db, ids
from ..core.dates import IST, now
from ..core.errors import Forbidden, NotFound
from ..core.jsonx import dumps
from .common import Ctx, camel

DEFAULT_SETTINGS: dict = {
    "wakeWord": "Hey Munim",
    "language": "hinglish",
    "confirmBeforeSave": True,
    "warnOverdue": True,
    "readTotals": True,
    "voiceOwnerOnly": False,
    "aadhatPct": 2,
    "mandiFeePct": 1,
    "palledariPerQtl": 12,
    "hamaliPerQtl": 10,
    "weighingFlat": 150,
    "defaultCreditDays": 15,
    "defaultCreditLimit": 200000,
    "autoReports": {"daily": True, "weekly": True, "monthly": False},
    "alerts": {"due": True, "limit": True, "truck": True, "report": True, "stock": True},
    "pdf": {"paper": "a4", "language": "english", "showBalance": True, "upiQr": True},
    # When automatic jobs run (IST).
    "times": {"dailyReport": "20:00", "dueReminders": "09:00", "stockCheck": "08:00", "weeklyReport": "09:00"},
}

FIRM_FIELDS = {
    "name": "name",
    "shortName": "short_name",
    "business": "business",
    "mandi": "mandi",
    "address": "address",
    "phone": "phone",
    "licenceNo": "licence_no",
    "gstin": "gstin",
    "upiId": "upi_id",
    "financialYear": "financial_year",
}


def merged_settings(stored: dict | None) -> dict:
    out = copy.deepcopy(DEFAULT_SETTINGS)
    for k, v in (stored or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k].update(v)
        else:
            out[k] = v
    return out


async def get(conn: db.Conn, firm_id: str) -> dict:
    row = await db.one(conn, "SELECT * FROM firms WHERE id = %s", firm_id)
    if not row:
        raise NotFound("Firm not found")
    return row


def public(firm: dict) -> dict:
    out = camel(firm, drop=("settings",))
    out["cashOpening"] = firm["cash_opening"]
    out["upiOpening"] = firm["upi_opening"]
    return out


async def update(conn: db.Conn, ctx: Ctx, patch: dict) -> dict:
    if not ctx.is_owner:
        raise Forbidden("Only the owner can change firm details")
    sets, vals = [], []
    for key, col in FIRM_FIELDS.items():
        if key in patch and patch[key] is not None:
            sets.append(f"{col} = %s")
            vals.append(patch[key])
    if sets:
        await db.run(conn, f"UPDATE firms SET {', '.join(sets)} WHERE id = %s", *vals, ctx.firm_id)
    if patch.get("cashOpening") is not None or patch.get("upiOpening") is not None:
        # "Cash in hand today": re-anchor both openings to today so every other day stays derivable.
        from ..core.dates import today
        from ..domain import calc
        from . import books

        firm = await get(conn, ctx.firm_id)
        data = await books.load(conn, ctx.firm_id)
        t = today()
        cash, upi = patch.get("cashOpening"), patch.get("upiOpening")
        cash = cash if cash is not None else calc.opening_on("cash", firm, data["bills"], data["payments"], t)
        upi = upi if upi is not None else calc.opening_on("upi", firm, data["bills"], data["payments"], t)
        await db.run(conn, "UPDATE firms SET cash_opening = %s, upi_opening = %s, opening_date = %s WHERE id = %s", cash, upi, t, ctx.firm_id)
    return await get(conn, ctx.firm_id)


async def get_settings(conn: db.Conn, firm_id: str) -> dict:
    out = merged_settings(await db.val(conn, "SELECT settings FROM firms WHERE id = %s", firm_id))
    out.pop("demoSeries", None)
    return out


async def _demo_series(conn: db.Conn, firm_id: str):
    return (await db.val(conn, "SELECT settings FROM firms WHERE id = %s", firm_id) or {}).get("demoSeries")


async def update_settings(conn: db.Conn, ctx: Ctx, patch: dict) -> dict:
    patch = {k: v for k, v in patch.items() if k != "demoSeries"}
    current = await get_settings(conn, ctx.firm_id)
    merged = merged_settings({**current, **{k: ({**current.get(k, {}), **v} if isinstance(v, dict) else v) for k, v in patch.items()}})
    stored = {**merged}
    demo = await _demo_series(conn, ctx.firm_id)
    if demo:
        stored["demoSeries"] = demo
    await db.run(conn, "UPDATE firms SET settings = %s::jsonb WHERE id = %s", dumps(stored).decode(), ctx.firm_id)
    await sync_schedules(conn, ctx.firm_id, merged)
    return merged


# ------------------------------------------------------------------ recurring jobs


def next_run(every: str, at_time: time, weekday: int | None, day_of_month: int | None, after: datetime) -> datetime:
    """Next run strictly after `after`, in IST wall-clock time."""
    local = after.astimezone(IST)
    if every == "hourly":
        return (local.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)).astimezone(IST)
    candidate = datetime.combine(local.date(), at_time, IST)
    if every == "daily":
        return candidate if candidate > local else candidate + timedelta(days=1)
    if every == "weekly":
        wd = weekday or 0
        days = (wd - local.weekday()) % 7
        candidate = datetime.combine(local.date() + timedelta(days=days), at_time, IST)
        return candidate if candidate > local else candidate + timedelta(days=7)
    # monthly
    dom = max(1, min(day_of_month or 1, 28))
    candidate = datetime.combine(date(local.year, local.month, dom), at_time, IST)
    if candidate <= local:
        y, m = (local.year + 1, 1) if local.month == 12 else (local.year, local.month + 1)
        candidate = datetime.combine(date(y, m, dom), at_time, IST)
    return candidate


def _t(s: str) -> time:
    h, m = (s or "09:00").split(":")
    return time(int(h), int(m))


def schedule_plan(settings: dict) -> list[dict]:
    """What should run for a firm, given its settings."""
    t = settings.get("times", {})
    auto, alerts = settings.get("autoReports", {}), settings.get("alerts", {})
    return [
        {"job": "daily_report", "every": "daily", "at": _t(t.get("dailyReport", "20:00")), "enabled": bool(auto.get("daily"))},
        {"job": "weekly_report", "every": "weekly", "at": _t(t.get("weeklyReport", "09:00")), "weekday": 0, "enabled": bool(auto.get("weekly"))},
        {"job": "monthly_report", "every": "monthly", "at": _t(t.get("weeklyReport", "09:00")), "day": 1, "enabled": bool(auto.get("monthly"))},
        {"job": "due_reminders", "every": "daily", "at": _t(t.get("dueReminders", "09:00")), "enabled": bool(alerts.get("due"))},
        {"job": "stock_check", "every": "daily", "at": _t(t.get("stockCheck", "08:00")), "enabled": bool(alerts.get("stock"))},
    ]


async def sync_schedules(conn: db.Conn, firm_id: str, settings: dict) -> None:
    for p in schedule_plan(settings):
        nr = next_run(p["every"], p["at"], p.get("weekday"), p.get("day"), now())
        await db.run(
            conn,
            """INSERT INTO schedules (id, firm_id, job, every, at_time, weekday, day_of_month, enabled, next_run_at)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
               ON CONFLICT (firm_id, job) DO UPDATE
                 SET every = EXCLUDED.every, at_time = EXCLUDED.at_time, weekday = EXCLUDED.weekday,
                     day_of_month = EXCLUDED.day_of_month, enabled = EXCLUDED.enabled,
                     next_run_at = CASE WHEN schedules.at_time IS DISTINCT FROM EXCLUDED.at_time
                                          OR NOT schedules.enabled THEN EXCLUDED.next_run_at
                                        ELSE schedules.next_run_at END""",
            ids.new("sch"),
            firm_id,
            p["job"],
            p["every"],
            p["at"],
            p.get("weekday"),
            p.get("day"),
            p["enabled"],
            nr,
        )


async def ensure_system_schedules(conn: db.Conn) -> None:
    """Housekeeping that is not tied to a firm."""
    await db.run(
        conn,
        """INSERT INTO schedules (id, firm_id, job, every, at_time, enabled, next_run_at)
           SELECT %s, NULL, 'cleanup', 'hourly', '00:00', true, now()
           WHERE NOT EXISTS (SELECT 1 FROM schedules WHERE firm_id IS NULL AND job = 'cleanup')""",
        ids.new("sch"),
    )
