"""Trips, activity log, notifications and reminders."""

from __future__ import annotations

from datetime import datetime

from ..core import db, events, ids
from ..core.dates import Span, now, parse_ts
from ..core.errors import Invalid, NotFound
from ..core.money import dec
from .common import Ctx, camel, client_id, log_activity

# ================================================================== trips

TRIP_FIELDS = {
    "vehicleNo": "vehicle_no",
    "status": "status",
    "from": "from_place",
    "to": "to_place",
    "departure": "departure",
    "eta": "eta",
    "progress": "progress",
    "load": "load",
    "qty": "qty",
    "billNo": "bill_no",
    "driver": "driver",
    "driverPhone": "driver_phone",
    "freight": "freight",
    "freightPaid": "freight_paid",
    "transporterId": "transporter_id",
    "note": "note",
}


def public_trip(r: dict) -> dict:
    return camel(r, {"from_place": "from", "to_place": "to"}, drop=("firm_id", "created_at", "updated_at"))


async def trips(firm_id: str) -> list[dict]:
    async with db.read() as conn:
        rows = await db.all(conn, "SELECT * FROM trips WHERE firm_id = %s ORDER BY coalesce(departure, created_at) DESC", firm_id)
    return [public_trip(r) for r in rows]


def _trip_values(data: dict) -> dict:
    out = {}
    for k, col in TRIP_FIELDS.items():
        if k in data:
            v = data[k]
            if k in ("departure", "eta") and v:
                v = parse_ts(v)
            if k in ("qty", "freight"):
                v = dec(v)
            out[col] = v
    if "status" in out and out["status"] not in ("scheduled", "loading", "transit", "delivered"):
        raise Invalid("Unknown trip status")
    return out


async def create_trip(ctx: Ctx, data: dict) -> dict:
    vals = _trip_values(data)
    if not vals.get("vehicle_no"):
        raise Invalid("Vehicle number is needed")
    vals.setdefault("status", "scheduled")
    cols = ["id", "firm_id", *vals.keys()]
    async with db.tx() as conn:
        tid = await client_id(conn, "trips", data.get("id"), "t")
        await db.run(conn, f"INSERT INTO trips ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})", tid, ctx.firm_id, *vals.values())
        await log_activity(conn, ctx, "transport", f"Trip added · {vals['vehicle_no']}", f"{vals.get('from_place', '')} → {vals.get('to_place', '')}", href="/transport")
        row = await db.one(conn, "SELECT * FROM trips WHERE id = %s", tid)
    await events.changed(ctx.firm_id, "trip", "created", tid)
    return public_trip(row)


async def update_trip(ctx: Ctx, trip_id: str, data: dict) -> dict:
    vals = _trip_values(data)
    if not vals:
        raise Invalid("Nothing to change")
    async with db.tx() as conn:
        sets = ", ".join(f"{c} = %s" for c in vals)
        n = await db.run(conn, f"UPDATE trips SET {sets}, updated_at = now() WHERE firm_id = %s AND id = %s", *vals.values(), ctx.firm_id, trip_id)
        if not n:
            raise NotFound("Trip not found")
        row = await db.one(conn, "SELECT * FROM trips WHERE id = %s", trip_id)
        if "status" in vals:
            await log_activity(conn, ctx, "transport", f"{row['vehicle_no']} · {row['status']}", f"{row['from_place']} → {row['to_place']}", href="/transport")
    await events.changed(ctx.firm_id, "trip", "updated", trip_id)
    return public_trip(row)


# ================================================================== activity


async def activity(firm_id: str, *, span: Span | None = None, source: str | None = None, kind: str | None = None, q: str | None = None, limit: int = 300) -> list[dict]:
    where, vals = ["firm_id = %s"], [firm_id]
    if span:
        a, z = span.bounds()
        where.append("at >= %s AND at < %s")
        vals += [a, z]
    if source in ("voice", "manual", "auto"):
        where.append("source = %s")
        vals.append(source)
    if kind:
        where.append("kind = %s")
        vals.append(kind)
    if q:
        where.append("(title || ' ' || detail || ' ' || who || ' ' || coalesce(quote, '')) ILIKE %s")
        vals.append(f"%{q}%")
    async with db.read() as conn:
        rows = await db.all(conn, f"SELECT id, seq, at, source, kind, who, title, detail, quote, status, href FROM activity WHERE {' AND '.join(where)} ORDER BY seq DESC LIMIT %s", *vals, min(limit, 1000))
    return [{**r, "id": str(r["id"])} for r in rows]


# ================================================================== notifications


async def notifications(firm_id: str, user_id: str, *, unread_only: bool = False) -> list[dict]:
    async with db.read() as conn:
        rows = await db.all(
            conn,
            f"""SELECT id, kind, tone, tag, title, detail, href, action, read_at, created_at FROM notifications
                WHERE firm_id = %s AND (user_id IS NULL OR user_id = %s) {"AND read_at IS NULL" if unread_only else ""}
                ORDER BY created_at DESC LIMIT 200""",
            firm_id,
            user_id,
        )
    return [{**camel(r, drop=("read_at",)), "at": r["created_at"], "read": r["read_at"] is not None} for r in rows]


async def mark_read(ctx: Ctx, ids_: list[str] | None) -> int:
    async with db.tx() as conn:
        if ids_:
            n = await db.run(conn, "UPDATE notifications SET read_at = now() WHERE firm_id = %s AND id = ANY(%s) AND read_at IS NULL", ctx.firm_id, ids_)
        else:
            n = await db.run(conn, "UPDATE notifications SET read_at = now() WHERE firm_id = %s AND read_at IS NULL AND (user_id IS NULL OR user_id = %s)", ctx.firm_id, ctx.user_id)
    if n:
        await events.changed(ctx.firm_id, "notification", "read")
    return n


# ================================================================== reminders


def public_reminder(r: dict) -> dict:
    return camel(r, drop=("firm_id",))


async def reminders(firm_id: str, *, status: str | None = "pending") -> list[dict]:
    async with db.read() as conn:
        rows = await db.all(
            conn,
            f"""SELECT r.*, p.name AS party_name FROM reminders r LEFT JOIN parties p ON p.id = r.party_id
                WHERE r.firm_id = %s {"AND r.status = %s" if status else ""} ORDER BY r.due_at LIMIT 300""",
            *([firm_id, status] if status else [firm_id]),
        )
    return [public_reminder(r) for r in rows]


async def create_reminder(ctx: Ctx, *, due_at: datetime | str, note: str, party_id: str | None = None, channel: str = "app") -> dict:
    when = parse_ts(due_at) if isinstance(due_at, str) else due_at
    if when <= now():
        raise Invalid("Pick a time in the future", say="Yeh samay nikal chuka hai — aage ka samay boliye.")
    if not (note or "").strip():
        raise Invalid("What should I remind you about?")
    rid = ids.new("r")
    async with db.tx() as conn:
        await db.run(
            conn,
            "INSERT INTO reminders (id, firm_id, user_id, party_id, due_at, note, channel) VALUES (%s, %s, %s, %s, %s, %s, %s)",
            rid,
            ctx.firm_id,
            ctx.user_id,
            party_id,
            when,
            note.strip(),
            channel if channel in ("app", "email") else "app",
        )
        await log_activity(conn, ctx, "system", "Reminder set", f"{note.strip()} · {when.strftime('%d %b %H:%M')}")
        row = await db.one(conn, "SELECT * FROM reminders WHERE id = %s", rid)
    await events.changed(ctx.firm_id, "reminder", "created", rid)
    return public_reminder(row)


async def cancel_reminder(ctx: Ctx, reminder_id: str) -> None:
    async with db.tx() as conn:
        n = await db.run(conn, "UPDATE reminders SET status = 'cancelled' WHERE firm_id = %s AND id = %s AND status IN ('pending', 'queued')", ctx.firm_id, reminder_id)
    if not n:
        raise NotFound("Reminder not found")
    await events.changed(ctx.firm_id, "reminder", "cancelled", reminder_id)
