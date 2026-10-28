"""Read models: party khata, outstanding, cash / UPI / udhaar books.

Ledgers are computed from bills + payments (the single source of truth) rather
than stored twice. Bills keep their totals in the header row, so a whole firm's
books are two indexed queries; the API caches the result per firm.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date
from decimal import Decimal

from ..core import db
from ..core.dates import Span, iso_day, today
from ..core.errors import NotFound
from ..core.money import D0
from ..domain import calc
from .common import camel

BILL_COLS = "id, no, kind, party_id, date, mode, status, source, due_date, paid_now, paid_now_mode, upi_ref, total, qty, subtotal, aadhat, items_summary"
PAY_COLS = "id, no, party_id, date, amount, mode, direction, kind, particulars, against, source"
PARTY_COLS = "id, code, name, alias, type, phone, whatsapp, email, city, address, gstin, upi_id, credit_limit, credit_days, opening, opening_date, opening_due, opening_note, since"


async def load(conn: db.Conn, firm_id: str, *, party_id: str | None = None) -> dict:
    """Everything the ledger maths needs, in 3 queries."""
    if party_id:
        bills = await db.all(conn, f"SELECT {BILL_COLS} FROM bills WHERE firm_id = %s AND party_id = %s AND status <> 'cancelled' ORDER BY date, created_at", firm_id, party_id)
        pays = await db.all(conn, f"SELECT {PAY_COLS} FROM payments WHERE firm_id = %s AND party_id = %s ORDER BY date, created_at", firm_id, party_id)
        parties = await db.all(conn, f"SELECT {PARTY_COLS} FROM parties WHERE firm_id = %s AND id = %s", firm_id, party_id)
    else:
        bills = await db.all(conn, f"SELECT {BILL_COLS} FROM bills WHERE firm_id = %s AND status <> 'cancelled' ORDER BY date, created_at", firm_id)
        pays = await db.all(conn, f"SELECT {PAY_COLS} FROM payments WHERE firm_id = %s ORDER BY date, created_at", firm_id)
        parties = await db.all(conn, f"SELECT {PARTY_COLS} FROM parties WHERE firm_id = %s AND archived_at IS NULL ORDER BY name", firm_id)
    return {"bills": bills, "payments": pays, "parties": parties}


def public_party(p: dict) -> dict:
    out = camel(p)
    out["phone"] = p.get("phone") or ""
    out["whatsapp"] = p.get("whatsapp") or p.get("phone") or ""
    return out


def summaries(data: dict, ref: date | None = None) -> list[dict]:
    """Party summaries for every party (bills/payments grouped once — O(n), not O(n·m))."""
    t = ref or today()
    bills_by, pays_by = defaultdict(list), defaultdict(list)
    for b in data["bills"]:
        bills_by[b["party_id"]].append(b)
    for p in data["payments"]:
        if p["party_id"]:
            pays_by[p["party_id"]].append(p)
    out = []
    for party in data["parties"]:
        entries = calc.party_ledger(party, bills_by[party["id"]], pays_by[party["id"]])
        s = calc.summarize_party(party, entries, t)
        out.append({"party": public_party(party), **s, "dueStatus": calc.due_status(s, t)})
    return out


def outstanding(data: dict) -> dict:
    all_ = summaries(data)
    debtors = sorted((s for s in all_ if s["side"] == "dr"), key=lambda s: -s["balance"])
    creditors = sorted((s for s in all_ if s["side"] == "cr"), key=lambda s: s["balance"])
    receivable = sum((s["balance"] for s in debtors), D0)
    payable = -sum((s["balance"] for s in creditors), D0)
    aging = {k: sum((s["aging"][k] for s in debtors), D0) for k in ("b0", "b16", "b31", "b60")}
    return {
        "debtors": debtors,
        "creditors": creditors,
        "receivable": receivable,
        "payable": payable,
        "net": receivable - payable,
        "aging": aging,
        "overdueReceivable": sum((s["overdue"] for s in debtors), D0),
        "overduePayable": sum((s["overdue"] for s in creditors), D0),
    }


async def party_statement(conn: db.Conn, firm_id: str, party_id: str, span: Span | None) -> dict:
    data = await load(conn, firm_id, party_id=party_id)
    if not data["parties"]:
        raise NotFound("Party not found")
    party = data["parties"][0]
    entries = calc.party_ledger(party, data["bills"], data["payments"])
    summary = calc.summarize_party(party, entries, today())
    cut = calc.slice_ledger(entries, span)
    first = iso_day(entries[0]["date"]) if entries else party["since"]
    return {
        "party": public_party(party),
        "summary": {**summary, "dueStatus": calc.due_status(summary, today())},
        "period": span.as_dict() if span else {"from": first, "to": today(), "preset": "all", "label": "All entries"},
        "earliest": first,
        **cut,
    }


async def account_book(conn: db.Conn, firm_id: str, account: str, span: Span) -> dict:
    firm = await db.one(conn, "SELECT cash_opening, upi_opening, opening_date FROM firms WHERE id = %s", firm_id)
    data = await load(conn, firm_id)
    names = {p["id"]: p["name"] for p in data["parties"]}
    if account == "udhaar":
        return calc.udhaar_book(data["bills"], names, span, outstanding(data)["net"])
    opening = calc.opening_on(account, firm, data["bills"], data["payments"], span.start)
    return calc.account_book(account, opening, data["bills"], data["payments"], names, span)


async def earliest_day(conn: db.Conn, firm_id: str) -> date:
    d = await db.val(conn, "SELECT min(date) FROM bills WHERE firm_id = %s", firm_id)
    return iso_day(d) if d else today()


def net_balance(summary: dict) -> Decimal:
    return summary["balance"]
