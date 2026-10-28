"""Parties: buyers, kisans, suppliers, transporters, labour."""

from __future__ import annotations

from datetime import date

from ..core import db, events, ids
from ..core.dates import today
from ..core.errors import Conflict, Invalid, NotFound
from ..core.money import dec
from ..domain import match as matching
from . import books
from .auth import normalize_phone
from .common import Ctx, client_id, log_activity, next_number

TYPES = {"buyer", "kisan", "supplier", "transporter", "labour"}
EDITABLE = {
    "name": "name",
    "alias": "alias",
    "type": "type",
    "phone": "phone",
    "whatsapp": "whatsapp",
    "email": "email",
    "city": "city",
    "address": "address",
    "gstin": "gstin",
    "upiId": "upi_id",
    "creditLimit": "credit_limit",
    "creditDays": "credit_days",
}


async def list_with_summaries(firm_id: str, *, type_: str | None = None, q: str | None = None) -> list[dict]:
    async with db.read() as conn:
        data = await books.load(conn, firm_id)
    rows = books.summaries(data)
    if type_ and type_ != "all":
        rows = [r for r in rows if r["party"]["type"] == type_]
    if q:
        ql = q.lower()
        rows = [r for r in rows if ql in f"{r['party']['name']} {r['party']['alias']} {r['party']['phone']} {r['party']['city']} {r['party']['code']}".lower()]
    return rows


async def get(conn: db.Conn, firm_id: str, party_id: str) -> dict:
    row = await db.one(conn, f"SELECT {books.PARTY_COLS} FROM parties WHERE firm_id = %s AND id = %s", firm_id, party_id)
    if not row:
        raise NotFound("Party not found")
    return row


async def create(ctx: Ctx, data: dict) -> dict:
    name = (data.get("name") or "").strip()
    if len(name) < 2:
        raise Invalid("Party name is needed")
    ptype = data.get("type") or "buyer"
    if ptype not in TYPES:
        raise Invalid(f"Type must be one of {', '.join(sorted(TYPES))}")
    phone = normalize_phone(data["phone"]) if data.get("phone") else None
    async with db.tx() as conn:
        dup = await db.one(conn, "SELECT id FROM parties WHERE firm_id = %s AND lower(name) = lower(%s) AND archived_at IS NULL", ctx.firm_id, name)
        if dup:
            raise Conflict(f"{name} already exists", code="party_exists", data={"partyId": dup["id"]})
        from . import firms

        settings = await firms.get_settings(conn, ctx.firm_id)
        code = data.get("code")
        if not code or await db.one(conn, "SELECT 1 FROM parties WHERE firm_id = %s AND code = %s", ctx.firm_id, code):
            _, code = await next_number(conn, ctx.firm_id, "party")
        pid = await client_id(conn, "parties", data.get("id"), "p")
        t = today()
        await db.run(
            conn,
            """INSERT INTO parties (id, firm_id, code, name, alias, type, phone, whatsapp, email, city, address, gstin, upi_id,
                                    credit_limit, credit_days, opening, opening_date, opening_note, since)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            pid,
            ctx.firm_id,
            code,
            name,
            (data.get("alias") or name.split()[0]).strip(),
            ptype,
            phone,
            normalize_phone(data["whatsapp"]) if data.get("whatsapp") else phone,
            data.get("email") or None,
            data.get("city") or "",
            data.get("address"),
            data.get("gstin"),
            data.get("upiId"),
            dec(data["creditLimit"]) if data.get("creditLimit") not in (None, "") else (dec(settings["defaultCreditLimit"]) if ptype == "buyer" else None),
            int(data.get("creditDays") or settings["defaultCreditDays"]),
            dec(data.get("opening") or 0),
            date.fromisoformat(data["openingDate"]) if data.get("openingDate") else t,
            data.get("openingNote"),
            t,
        )
        await log_activity(conn, ctx, "party", f"Party added · {name}", f"{ptype.title()}{' · +91 ' + phone if phone else ' · no mobile yet'}", href=f"/parties/{pid}")
        row = await get(conn, ctx.firm_id, pid)
    await events.changed(ctx.firm_id, "party", "created", pid)
    return books.public_party(row)


async def update(ctx: Ctx, party_id: str, patch: dict) -> dict:
    sets, vals = [], []
    for key, col in EDITABLE.items():
        if key not in patch:
            continue
        v = patch[key]
        if key in ("phone", "whatsapp") and v:
            v = normalize_phone(v)
        if key == "type" and v not in TYPES:
            raise Invalid("Unknown party type")
        if key == "creditLimit" and v not in (None, ""):
            v = dec(v)
        sets.append(f"{col} = %s")
        vals.append(v or None if key not in ("name", "alias", "city", "type", "creditDays") else v)
    if not sets:
        raise Invalid("Nothing to change")
    async with db.tx() as conn:
        before = await get(conn, ctx.firm_id, party_id)
        await db.run(conn, f"UPDATE parties SET {', '.join(sets)}, updated_at = now() WHERE firm_id = %s AND id = %s", *vals, ctx.firm_id, party_id)
        changed = ", ".join(k for k in patch if k in EDITABLE)
        await log_activity(conn, ctx, "party", f"Party updated · {before['name']}", changed, href=f"/parties/{party_id}")
        row = await get(conn, ctx.firm_id, party_id)
    await events.changed(ctx.firm_id, "party", "updated", party_id)
    return books.public_party(row)


async def set_phone(ctx: Ctx, party_id: str, phone: str) -> dict:
    """Used by the 'mobile number needed for udhaar' form and by voice."""
    phone = normalize_phone(phone)
    async with db.tx() as conn:
        p = await get(conn, ctx.firm_id, party_id)
        await db.run(
            conn,
            "UPDATE parties SET phone = %s, whatsapp = coalesce(nullif(whatsapp, ''), %s), updated_at = now() WHERE firm_id = %s AND id = %s",
            phone,
            phone,
            ctx.firm_id,
            party_id,
        )
        await log_activity(conn, ctx, "party", f"Mobile added · {p['name']}", f"+91 {phone[:5]} {phone[5:]}", href=f"/parties/{party_id}")
        row = await get(conn, ctx.firm_id, party_id)
    await events.changed(ctx.firm_id, "party", "updated", party_id)
    return books.public_party(row)


async def archive(ctx: Ctx, party_id: str) -> None:
    async with db.tx() as conn:
        p = await get(conn, ctx.firm_id, party_id)
        await db.run(conn, "UPDATE parties SET archived_at = now() WHERE firm_id = %s AND id = %s", ctx.firm_id, party_id)
        await log_activity(conn, ctx, "party", f"Party archived · {p['name']}", "History is kept")
    await events.changed(ctx.firm_id, "party", "archived", party_id)


async def directory(conn: db.Conn, firm_id: str) -> list[dict]:
    """Small list for matching (the agent caches it)."""
    return await db.all(conn, "SELECT id, name, alias, type, phone, credit_days, credit_limit FROM parties WHERE firm_id = %s AND archived_at IS NULL", firm_id)


async def resolve(conn: db.Conn, firm_id: str, spoken: str) -> dict:
    return matching.match(spoken, await directory(conn, firm_id))
