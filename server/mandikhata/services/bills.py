"""Sale bills and purchase entries.

Rules
  * Numbers come from a per-firm counter (MB-1043, PB-315) and are never reused.
  * Totals are computed on the server (same maths as the web form) and stored on the bill.
  * Udhaar needs the party's mobile number (PartyPhoneRequired → the client asks for it).
  * POST with an Idempotency-Key never creates two bills (double taps, voice retries).
  * Saving moves stock; cancelling moves it back. Every edit of a saved bill is kept in history.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from ..core import db, events, ids
from ..core.dates import Span, add_days, iso_day, now_on_business_day, parse_ts
from ..core.errors import Conflict, Invalid, NotFound, PartyPhoneRequired
from ..core.money import D0, dec, inr, num
from ..domain import calc
from . import books, firms, stock
from .common import Ctx, camel, client_id, log_activity, notify, take_number

MODES = {"cash", "upi", "udhaar"}


def _phone_required(party: dict, kind: str) -> PartyPhoneRequired:
    who = party.get("alias") or party["name"]
    verb = "udhaar dene" if kind == "sale" else "udhaar lene"
    return PartyPhoneRequired(
        f"{party['name']} has no mobile number. Add it to record udhaar.",
        say=f"{who} ka mobile number hamare paas nahi hai. {verb.capitalize()} ke liye pehle unka mobile number add kijiye.",
        data={"party": {"id": party["id"], "name": party["name"]}, "reason": "udhaar"},
    )


def _clean_items(items: list[dict]) -> list[dict]:
    out = []
    for i, it in enumerate(items or []):
        commodity = (it.get("commodity") or "").strip()
        qty, rate = dec(it.get("qty")), dec(it.get("rate"))
        if not commodity:
            raise Invalid(f"Item {i + 1}: commodity is missing", say="Kaunsa maal hai?")
        if qty <= 0:
            raise Invalid(f"Item {i + 1}: quantity must be more than 0", say=f"{commodity} kitne quintal?")
        if rate <= 0:
            raise Invalid(f"Item {i + 1}: rate must be more than 0", say=f"{commodity} ka rate kya hai?")
        out.append({"commodity": commodity, "variety": (it.get("variety") or "").strip(), "bags": dec(it.get("bags") or 0), "qty": qty, "rate": rate})
    if not out:
        raise Invalid("Add at least one item", say="Bill mein kya maal hai?")
    return out


def _clean_charges(charges: list[dict]) -> list[dict]:
    out = []
    for c in charges or []:
        if c.get("kind") not in ("percent", "perQtl", "flat"):
            raise Invalid("Charge kind must be percent, perQtl or flat")
        out.append({"label": (c.get("label") or "Charge").strip(), "kind": c["kind"], "value": dec(c.get("value")), "sign": -1 if int(c.get("sign", 1)) < 0 else 1})
    return out


async def _party(conn: db.Conn, firm_id: str, party_id: str) -> dict:
    p = await db.one(conn, f"SELECT {books.PARTY_COLS} FROM parties WHERE firm_id = %s AND id = %s AND archived_at IS NULL", firm_id, party_id)
    if not p:
        raise NotFound("Party not found", say="Yeh party nahi mili.")
    return p


async def _write_lines(conn: db.Conn, bill_id: str, items: list[dict], lines: list[dict]) -> None:
    await db.run(conn, "DELETE FROM bill_items WHERE bill_id = %s", bill_id)
    await db.run(conn, "DELETE FROM bill_charges WHERE bill_id = %s", bill_id)
    for pos, it in enumerate(items):
        await db.run(
            conn,
            "INSERT INTO bill_items (id, bill_id, pos, commodity, variety, bags, qty, rate, amount) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)",
            ids.new("bi"),
            bill_id,
            pos,
            it["commodity"],
            it["variety"],
            it["bags"],
            it["qty"],
            it["rate"],
            calc.item_amount(it),
        )
    for pos, c in enumerate(lines):
        await db.run(
            conn,
            "INSERT INTO bill_charges (id, bill_id, pos, label, kind, value, sign, amount) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            ids.new("bc"),
            bill_id,
            pos,
            c["label"],
            c["kind"],
            c["value"],
            c["sign"],
            c["amount"],
        )


# ------------------------------------------------------------------ create


async def create(ctx: Ctx, data: dict, *, idempotency_key: str | None = None) -> dict:
    kind = data.get("kind") or "sale"
    if kind not in ("sale", "purchase"):
        raise Invalid("kind must be sale or purchase")
    mode = data.get("mode") or "cash"
    if mode not in MODES:
        raise Invalid("mode must be cash, upi or udhaar")
    status = data.get("status") or "saved"
    if status not in ("draft", "saved"):
        raise Invalid("status must be draft or saved")
    items = _clean_items(data.get("items") or [])

    async with db.tx() as conn:
        if idempotency_key:
            existing = await db.val(conn, "SELECT no FROM bills WHERE firm_id = %s AND idempotency_key = %s", ctx.firm_id, idempotency_key)
            if existing:
                return await _get(conn, ctx.firm_id, existing)
        party = await _party(conn, ctx.firm_id, data.get("partyId") or "")
        if mode == "udhaar" and not party["phone"]:
            raise _phone_required(party, kind)
        settings = await firms.get_settings(conn, ctx.firm_id)
        charges = _clean_charges(data["charges"]) if data.get("charges") is not None else calc.default_charges(kind, settings)
        totals = calc.compute_bill(items, charges)
        when: datetime = parse_ts(data["date"]) if data.get("date") else now_on_business_day()
        paid_now = dec(data.get("paidNow")) if mode == "udhaar" and data.get("paidNow") else None
        if paid_now is not None and paid_now >= totals["total"]:
            raise Invalid("Part paid now must be less than the bill total", say="Itna toh poora bill hai — cash ya UPI boliye.")
        due = None
        if mode == "udhaar":
            due = date.fromisoformat(data["dueDate"]) if data.get("dueDate") else add_days(iso_day(when), int(party["credit_days"] or settings["defaultCreditDays"]))
        no = await take_number(conn, ctx.firm_id, f"bill:{kind}", data.get("no"), "bills")
        bill_id = await client_id(conn, "bills", data.get("id"), "b")
        await db.run(
            conn,
            """INSERT INTO bills (id, firm_id, no, kind, party_id, date, mode, status, source, due_date, paid_now, paid_now_mode,
                                  upi_ref, vehicle_no, notes, subtotal, qty, total, aadhat, items_summary, created_by, created_by_user, idempotency_key)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            bill_id,
            ctx.firm_id,
            no,
            kind,
            party["id"],
            when,
            mode,
            status,
            data.get("source") if data.get("source") in ("voice", "manual") else ctx.source,
            due,
            paid_now,
            (data.get("paidNowMode") or "cash") if paid_now else None,
            data.get("upiRef"),
            data.get("vehicleNo"),
            data.get("notes"),
            totals["subtotal"],
            totals["qty"],
            totals["total"],
            totals["aadhat"],
            totals["itemsSummary"],
            ctx.who,
            ctx.user_id,
            idempotency_key,
        )
        await _write_lines(conn, bill_id, items, totals["charges"])
        label = "Sale bill" if kind == "sale" else "Purchase"
        detail = f"{totals['itemsSummary']} · {_mode_text(mode, paid_now)} · {inr(totals['total'])}"
        if status == "saved":
            await stock.apply_bill(conn, ctx.firm_id, kind, items, +1)
            await log_activity(conn, ctx, "bill" if kind == "sale" else "purchase", f"{label} {no} · {party['name']}", detail, href=f"/bills/{no}")
            await _limit_alert(conn, ctx.firm_id, party, settings)
        else:
            await log_activity(conn, ctx, "bill" if kind == "sale" else "purchase", f"Draft {label.lower()} {no} · {party['name']}", detail, status="waiting", href=f"/bills/{no}")
        out = await _get(conn, ctx.firm_id, no)
    await events.changed(ctx.firm_id, "bill", "created", no, status=status)
    return out


def _mode_text(mode: str, paid_now) -> str:
    if mode == "udhaar":
        return f"Udhaar{f' (₹{num(paid_now)} paid now)' if paid_now else ''}"
    return "UPI" if mode == "upi" else "Cash"


async def _limit_alert(conn: db.Conn, firm_id: str, party: dict, settings: dict) -> None:
    if not settings.get("alerts", {}).get("limit") or not party.get("credit_limit"):
        return
    data = await books.load(conn, firm_id, party_id=party["id"])
    entries = calc.party_ledger(party, data["bills"], data["payments"])
    bal = entries[-1]["balance"] if entries else D0
    if bal > dec(party["credit_limit"]):
        await notify(
            conn,
            firm_id,
            "payment",
            f"{party['name']} is over the credit limit",
            f"Balance {inr(bal)} · limit {inr(party['credit_limit'])}",
            tone="danger",
            tag="Credit limit",
            href=f"/parties/{party['id']}",
            action="Open khata",
            dedupe_key=f"limit:{party['id']}:{iso_day(datetime.now())}",
        )


# ------------------------------------------------------------------ read


async def _get(conn: db.Conn, firm_id: str, no: str) -> dict:
    b = await db.one(conn, "SELECT * FROM bills WHERE firm_id = %s AND no = %s", firm_id, no.upper())
    if not b:
        raise NotFound(f"Bill {no} not found", say=f"Bill {no} nahi mila.")
    items = await db.all(conn, "SELECT id, commodity, variety, bags, qty, rate, amount FROM bill_items WHERE bill_id = %s ORDER BY pos", b["id"])
    charges = await db.all(conn, "SELECT id, label, kind, value, sign, amount FROM bill_charges WHERE bill_id = %s ORDER BY pos", b["id"])
    history = await db.all(conn, 'SELECT at, field, from_value AS "from", to_value AS "to", by FROM bill_history WHERE bill_id = %s ORDER BY at', b["id"])
    party = await db.one(conn, "SELECT id, name, alias, phone, credit_limit FROM parties WHERE id = %s", b["party_id"])
    out = camel(b, drop=("firm_id", "idempotency_key", "created_by_user"))
    out.update({"items": items, "charges": charges, "history": history, "party": {**party, "phone": party["phone"] or ""}})
    return out


async def get(firm_id: str, no: str, *, with_impact: bool = False) -> dict:
    async with db.read() as conn:
        bill = await _get(conn, firm_id, no)
        if with_impact:
            data = await books.load(conn, firm_id, party_id=bill["partyId"])
            party = data["parties"][0]
            entries = calc.party_ledger(party, data["bills"], data["payments"])
            from ..core.dates import today

            summary = calc.summarize_party(party, entries, today())
            bill["partySummary"] = summary
            if bill["status"] == "draft":
                bill["impact"] = calc.draft_impact(bill["total"], bill["kind"], bill["mode"], bill["paidNow"], summary, party.get("credit_limit"))
    return bill


async def list_(firm_id: str, *, kind: str | None = None, mode: str | None = None, source: str | None = None, status: str = "active", q: str | None = None, span: Span | None = None, limit: int = 200, offset: int = 0) -> dict:
    where, vals = ["b.firm_id = %s"], [firm_id]
    if kind in ("sale", "purchase"):
        where.append("b.kind = %s")
        vals.append(kind)
    if mode in MODES:
        where.append("b.mode = %s")
        vals.append(mode)
    if source in ("voice", "manual", "auto"):
        where.append("b.source = %s")
        vals.append(source)
    if status == "active":
        where.append("b.status <> 'cancelled'")
    elif status in ("draft", "saved", "cancelled"):
        where.append("b.status = %s")
        vals.append(status)
    if q:
        where.append("(b.no ILIKE %s OR p.name ILIKE %s)")
        vals += [f"%{q}%", f"%{q}%"]
    if span:
        a, z = span.bounds()
        where.append("b.date >= %s AND b.date < %s")
        vals += [a, z]
    sql_where = " AND ".join(where)
    async with db.read() as conn:
        total = await db.val(conn, f"SELECT count(*) FROM bills b JOIN parties p ON p.id = b.party_id WHERE {sql_where}", *vals)
        rows = await db.all(
            conn,
            f"""SELECT b.id, b.no, b.kind, b.party_id, p.name AS party_name, b.date, b.mode, b.status, b.source, b.due_date,
                       b.paid_now, b.total, b.qty, b.items_summary, b.edited_at, b.created_by
                FROM bills b JOIN parties p ON p.id = b.party_id
                WHERE {sql_where} ORDER BY b.date DESC, b.created_at DESC LIMIT %s OFFSET %s""",
            *vals,
            min(limit, 500),
            offset,
        )
    return {"total": total, "items": [camel(r) for r in rows]}


# ------------------------------------------------------------------ change


async def update(ctx: Ctx, no: str, patch: dict) -> dict:
    """Edit a draft or a saved bill. Saved bills keep their number; every change is in history."""
    async with db.tx() as conn:
        b = await db.one(conn, "SELECT * FROM bills WHERE firm_id = %s AND no = %s FOR UPDATE", ctx.firm_id, no.upper())
        if not b:
            raise NotFound(f"Bill {no} not found", say=f"Bill {no} nahi mila.")
        if b["status"] == "cancelled":
            raise Conflict("A cancelled bill cannot be edited", say=f"{b['no']} cancel ho chuka hai.")
        old_items = await db.all(conn, "SELECT commodity, variety, bags, qty, rate FROM bill_items WHERE bill_id = %s ORDER BY pos", b["id"])
        old_charges = await db.all(conn, "SELECT label, kind, value, sign FROM bill_charges WHERE bill_id = %s ORDER BY pos", b["id"])
        party = await _party(conn, ctx.firm_id, patch.get("partyId") or b["party_id"])
        items = _clean_items(patch["items"]) if "items" in patch else [dict(i) for i in old_items]
        # Voice shortcuts: change the rate / quantity of one item ("rate 5650 kar do").
        if "rate" in patch or "qty" in patch:
            idx = _item_index(items, patch.get("commodity"))
            if "rate" in patch:
                items[idx]["rate"] = dec(patch["rate"])
            if "qty" in patch:
                items[idx]["qty"] = dec(patch["qty"])
            items = _clean_items(items)
        charges = _clean_charges(patch["charges"]) if "charges" in patch else [dict(c) for c in old_charges]
        mode = patch.get("mode") or b["mode"]
        if mode not in MODES:
            raise Invalid("mode must be cash, upi or udhaar")
        if mode == "udhaar" and not party["phone"]:
            raise _phone_required(party, b["kind"])
        totals = calc.compute_bill(items, charges)
        paid_now = (dec(patch["paidNow"]) if patch.get("paidNow") else None) if "paidNow" in patch else b["paid_now"]
        if mode != "udhaar":
            paid_now = None
        due = b["due_date"]
        if mode == "udhaar" and (patch.get("dueDate") or not due):
            due = date.fromisoformat(patch["dueDate"]) if patch.get("dueDate") else add_days(iso_day(b["date"]), int(party["credit_days"] or 15))
        if mode != "udhaar":
            due = None

        old_party_name = await db.val(conn, "SELECT name FROM parties WHERE id = %s", b["party_id"])
        history = _diff({**b, "party_name": old_party_name}, old_items, items, totals, mode, paid_now, due, party)
        await db.run(
            conn,
            """UPDATE bills SET party_id = %s, mode = %s, paid_now = %s, paid_now_mode = %s, due_date = %s, upi_ref = %s,
                     vehicle_no = %s, notes = %s, subtotal = %s, qty = %s, total = %s, aadhat = %s, items_summary = %s,
                     edited_at = CASE WHEN status = 'saved' THEN now() ELSE edited_at END, updated_at = now()
               WHERE id = %s""",
            party["id"],
            mode,
            paid_now,
            (patch.get("paidNowMode") or b["paid_now_mode"] or "cash") if paid_now else None,
            due,
            patch.get("upiRef", b["upi_ref"]),
            patch.get("vehicleNo", b["vehicle_no"]),
            patch.get("notes", b["notes"]),
            totals["subtotal"],
            totals["qty"],
            totals["total"],
            totals["aadhat"],
            totals["itemsSummary"],
            b["id"],
        )
        await _write_lines(conn, b["id"], items, totals["charges"])
        if b["status"] == "saved":
            await stock.apply_bill(conn, ctx.firm_id, b["kind"], old_items, -1)
            await stock.apply_bill(conn, ctx.firm_id, b["kind"], items, +1)
        for field, frm, to in history:
            await db.run(conn, "INSERT INTO bill_history (bill_id, field, from_value, to_value, by) VALUES (%s, %s, %s, %s, %s)", b["id"], field, frm, to, ctx.who)
        if history:
            await log_activity(conn, ctx, "update", f"{b['no']} updated · {party['name']}", "; ".join(f"{f}: {a} → {z}" for f, a, z in history), href=f"/bills/{b['no']}")
        out = await _get(conn, ctx.firm_id, b["no"])
    await events.changed(ctx.firm_id, "bill", "updated", b["no"])
    return out


def _item_index(items: list[dict], commodity: str | None) -> int:
    if commodity:
        for i, it in enumerate(items):
            if it["commodity"].lower() == commodity.lower():
                return i
    if len(items) > 1 and not commodity:
        raise Invalid("Which item? This bill has more than one", say="Is bill mein ek se zyada maal hai — kaunsa?")
    return 0


def _diff(b: dict, old_items: list[dict], items: list[dict], totals: dict, mode: str, paid_now, due, party: dict) -> list[tuple[str, str, str]]:
    out = []
    if party["id"] != b["party_id"]:
        out.append(("Party", b.get("party_name") or b["party_id"], party["name"]))
    for i, it in enumerate(items):
        old = old_items[i] if i < len(old_items) else None
        if not old:
            out.append(("Item", "—", f"{it['commodity']} {num(it['qty'])} qtl × {inr(it['rate'])}"))
            continue
        if dec(old["rate"]) != it["rate"]:
            out.append((f"{it['commodity']} rate", inr(old["rate"]), inr(it["rate"])))
        if dec(old["qty"]) != it["qty"]:
            out.append((f"{it['commodity']} qty", f"{num(old['qty'])} qtl", f"{num(it['qty'])} qtl"))
    for old in old_items[len(items):]:
        out.append(("Item", f"{old['commodity']} {num(old['qty'])} qtl", "removed"))
    if mode != b["mode"]:
        out.append(("Account", b["mode"], mode))
    if dec(paid_now) != dec(b["paid_now"]):
        out.append(("Paid now", inr(b["paid_now"] or 0), inr(paid_now or 0)))
    if due != b["due_date"] and mode == "udhaar":
        out.append(("Due date", str(b["due_date"] or "—"), str(due)))
    if totals["total"] != b["total"]:
        out.append(("Total", inr(b["total"]), inr(totals["total"])))
    return out


async def confirm(ctx: Ctx, no: str) -> dict:
    """Draft → saved. Idempotent: confirming a saved bill is a no-op."""
    async with db.tx() as conn:
        b = await db.one(conn, "SELECT * FROM bills WHERE firm_id = %s AND no = %s FOR UPDATE", ctx.firm_id, no.upper())
        if not b:
            raise NotFound(f"Bill {no} not found", say=f"Bill {no} nahi mila.")
        if b["status"] == "cancelled":
            raise Conflict("This bill was cancelled", say=f"{b['no']} cancel ho chuka hai.")
        if b["status"] == "saved":
            return await _get(conn, ctx.firm_id, b["no"])
        party = await _party(conn, ctx.firm_id, b["party_id"])
        if b["mode"] == "udhaar" and not party["phone"]:
            raise _phone_required(party, b["kind"])
        items = await db.all(conn, "SELECT commodity, qty, rate FROM bill_items WHERE bill_id = %s", b["id"])
        await db.run(conn, "UPDATE bills SET status = 'saved', updated_at = now() WHERE id = %s", b["id"])
        await stock.apply_bill(conn, ctx.firm_id, b["kind"], items, +1)
        label = "Sale bill" if b["kind"] == "sale" else "Purchase"
        await log_activity(conn, ctx, "bill" if b["kind"] == "sale" else "purchase", f"{label} {b['no']} saved · {party['name']}", f"{b['items_summary']} · {_mode_text(b['mode'], b['paid_now'])} · {inr(b['total'])}", href=f"/bills/{b['no']}")
        await _limit_alert(conn, ctx.firm_id, party, await firms.get_settings(conn, ctx.firm_id))
        out = await _get(conn, ctx.firm_id, b["no"])
    await events.changed(ctx.firm_id, "bill", "saved", b["no"])
    return out


async def cancel(ctx: Ctx, no: str, reason: str = "") -> dict:
    async with db.tx() as conn:
        b = await db.one(conn, "SELECT * FROM bills WHERE firm_id = %s AND no = %s FOR UPDATE", ctx.firm_id, no.upper())
        if not b:
            raise NotFound(f"Bill {no} not found", say=f"Bill {no} nahi mila.")
        if b["status"] == "cancelled":
            return await _get(conn, ctx.firm_id, b["no"])
        if b["status"] == "saved":
            items = await db.all(conn, "SELECT commodity, qty, rate FROM bill_items WHERE bill_id = %s", b["id"])
            await stock.apply_bill(conn, ctx.firm_id, b["kind"], items, -1)
        await db.run(conn, "UPDATE bills SET status = 'cancelled', updated_at = now() WHERE id = %s", b["id"])
        await db.run(conn, "INSERT INTO bill_history (bill_id, field, from_value, to_value, by) VALUES (%s, 'Status', %s, 'cancelled', %s)", b["id"], b["status"], ctx.who)
        await log_activity(conn, ctx, "bill", f"Cancelled {b['no']}", reason or ("Draft discarded" if b["status"] == "draft" else "Saved bill cancelled"), status="undone", href=f"/bills/{b['no']}")
        out = await _get(conn, ctx.firm_id, b["no"])
    await events.changed(ctx.firm_id, "bill", "cancelled", b["no"])
    return out


async def next_no(firm_id: str, kind: str) -> str:
    from .common import COUNTERS

    prefix, start, pad = COUNTERS[f"bill:{kind}"]
    async with db.read() as conn:
        v = await db.val(conn, "SELECT value FROM firm_counters WHERE firm_id = %s AND key = %s", firm_id, f"bill:{kind}")
    n = (v + 1) if v else start
    return f"{prefix}{str(n).zfill(pad)}"


async def items_for(conn: db.Conn, bill_ids: list[str]) -> dict[str, list[dict]]:
    if not bill_ids:
        return {}
    rows = await db.all(conn, "SELECT bill_id, commodity, qty, rate FROM bill_items WHERE bill_id = ANY(%s) ORDER BY bill_id, pos", bill_ids)
    out: dict[str, list[dict]] = {}
    for r in rows:
        out.setdefault(r["bill_id"], []).append(r)
    return out
