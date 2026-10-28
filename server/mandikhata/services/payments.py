"""Money received from parties, paid to parties, and shop expenses."""

from __future__ import annotations

from ..core import db, events, ids
from ..core.dates import Span, now_on_business_day, parse_ts
from ..core.errors import Invalid, NotFound
from ..core.money import dec, inr
from .common import Ctx, camel, client_id, log_activity, take_number


async def create(ctx: Ctx, data: dict, *, idempotency_key: str | None = None) -> dict:
    amount = dec(data.get("amount"))
    if amount <= 0:
        raise Invalid("Amount must be more than 0", say="Kitne rupaye?")
    mode = data.get("mode") or "cash"
    if mode not in ("cash", "upi"):
        raise Invalid("mode must be cash or upi")
    direction = data.get("direction") or "in"
    if direction not in ("in", "out"):
        raise Invalid("direction must be in or out")
    kind = data.get("kind") or ("receipt" if direction == "in" else "payment")
    if kind not in ("receipt", "payment", "expense"):
        raise Invalid("kind must be receipt, payment or expense")
    async with db.tx() as conn:
        if idempotency_key:
            hit = await db.one(conn, "SELECT * FROM payments WHERE firm_id = %s AND idempotency_key = %s", ctx.firm_id, idempotency_key)
            if hit:
                return camel(hit, drop=("firm_id", "idempotency_key", "created_by_user"))
        party = None
        if data.get("partyId"):
            party = await db.one(conn, "SELECT id, name FROM parties WHERE firm_id = %s AND id = %s", ctx.firm_id, data["partyId"])
            if not party:
                raise NotFound("Party not found")
        elif kind != "expense":
            raise Invalid("A receipt or payment needs a party")
        no = await take_number(conn, ctx.firm_id, f"pay:{kind}", data.get("no"), "payments")
        pid = await client_id(conn, "payments", data.get("id"), "pm")
        particulars = data.get("particulars") or (
            f"{'Received from' if direction == 'in' else 'Paid to'} {party['name']}" if party else ("Other income" if direction == "in" else "Expense")
        )
        await db.run(
            conn,
            """INSERT INTO payments (id, firm_id, no, party_id, date, amount, mode, direction, kind, particulars, against, source, created_by_user, idempotency_key)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            pid,
            ctx.firm_id,
            no,
            party["id"] if party else None,
            parse_ts(data["date"]) if data.get("date") else now_on_business_day(),
            amount,
            mode,
            direction,
            kind,
            particulars,
            data.get("against"),
            data.get("source") if data.get("source") in ("voice", "manual") else ctx.source,
            ctx.user_id,
            idempotency_key,
        )
        title = f"{'Receipt' if direction == 'in' else 'Payment'} {no}{' · ' + party['name'] if party else ''}"
        await log_activity(conn, ctx, "expense" if kind == "expense" else "payment", title, f"{mode.upper()} {inr(amount)} {'received' if direction == 'in' else 'paid'}", href=f"/parties/{party['id']}" if party else "/ledgers")
        row = await db.one(conn, "SELECT * FROM payments WHERE id = %s", pid)
    await events.changed(ctx.firm_id, "payment", "created", no)
    return camel(row, drop=("firm_id", "idempotency_key", "created_by_user"))


async def list_(firm_id: str, *, span: Span | None = None, party_id: str | None = None, kind: str | None = None) -> list[dict]:
    where, vals = ["firm_id = %s"], [firm_id]
    if span:
        a, z = span.bounds()
        where.append("date >= %s AND date < %s")
        vals += [a, z]
    if party_id:
        where.append("party_id = %s")
        vals.append(party_id)
    if kind:
        where.append("kind = %s")
        vals.append(kind)
    async with db.read() as conn:
        rows = await db.all(conn, f"SELECT * FROM payments WHERE {' AND '.join(where)} ORDER BY date DESC LIMIT 500", *vals)
    return [camel(r, drop=("firm_id", "idempotency_key", "created_by_user")) for r in rows]
