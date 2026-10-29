"""GET /sync — one snapshot of a firm's data in the web app's exact shapes (web/src/lib/types.ts).

The web app keeps the same store and screens; in API mode it fills the store from
this snapshot and re-syncs after every write or live event. Cached per firm
(invalidated on every write) and served with an ETag, so an unchanged re-sync is a 304.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta

from ..core import db
from ..core.dates import IST, iso_day, today
from ..core.money import D0, dec
from ..domain import calc
from . import firms
from .auth import public_user

PAYMENT_COLS = "id, no, party_id, date, amount, mode, direction, kind, particulars, against, source"


def _ts(v: datetime | None) -> str | None:
    return v.astimezone(IST).isoformat(timespec="seconds") if v else None


def _d(v: date | None) -> str | None:
    return v.isoformat() if v else None


def _n(v) -> float | int:
    d = dec(v)
    return int(d) if d == d.to_integral_value() else float(d)


def _month_series(bills: list[dict], t: date) -> list[dict]:
    """12 months ending with the current month; today's bills are left out (the web app adds them)."""
    months: list[tuple[int, int]] = []
    y, m = t.year, t.month
    for _ in range(12):
        months.insert(0, (y, m))
        y, m = (y - 1, 12) if m == 1 else (y, m - 1)
    buckets = {k: {"sales": D0, "purchase": D0, "cash": D0, "upi": D0, "udhaar": D0} for k in months}
    for b in bills:
        if b["status"] != "saved":
            continue
        d = iso_day(b["date"])
        key = (d.year, d.month)
        if key not in buckets or d == t:
            continue
        total = dec(b["total"])
        if b["kind"] == "sale":
            buckets[key]["sales"] += total
            buckets[key][b["mode"]] += total
        else:
            buckets[key]["purchase"] += total
    return [{"label": date(y, m, 1).strftime("%b"), **{k: _n(v) for k, v in vals.items()}} for (y, m), vals in buckets.items()]


def _day_series(bills: list[dict], t: date, days: int) -> list[dict]:
    """The `days` days before today (the web app appends today's live point)."""
    pts = calc.series(bills, t - timedelta(days=1), days)
    return [{"label": p["day"].strftime("%a %d"), **{k: _n(p[k]) for k in ("sales", "purchase", "cash", "upi", "udhaar")}} for p in pts]


async def snapshot(firm_id: str, user_id: str) -> dict:
    t = today()
    async with db.read() as conn:
        firm = await db.one(conn, "SELECT * FROM firms WHERE id = %s", firm_id)
        users = await db.all(conn, "SELECT * FROM users WHERE firm_id = %s AND disabled_at IS NULL ORDER BY role DESC, created_at", firm_id)
        parties = await db.all(conn, "SELECT * FROM parties WHERE firm_id = %s AND archived_at IS NULL ORDER BY code", firm_id)
        bills = await db.all(conn, "SELECT * FROM bills WHERE firm_id = %s ORDER BY date, created_at", firm_id)
        items = await db.all(conn, "SELECT i.* FROM bill_items i JOIN bills b ON b.id = i.bill_id WHERE b.firm_id = %s ORDER BY i.bill_id, i.pos", firm_id)
        charges = await db.all(conn, "SELECT c.* FROM bill_charges c JOIN bills b ON b.id = c.bill_id WHERE b.firm_id = %s ORDER BY c.bill_id, c.pos", firm_id)
        history = await db.all(conn, "SELECT h.* FROM bill_history h JOIN bills b ON b.id = h.bill_id WHERE b.firm_id = %s ORDER BY h.at", firm_id)
        payments = await db.all(conn, f"SELECT {PAYMENT_COLS} FROM payments WHERE firm_id = %s ORDER BY date, created_at", firm_id)
        trips = await db.all(conn, "SELECT * FROM trips WHERE firm_id = %s ORDER BY coalesce(departure, created_at) DESC", firm_id)
        stock = await db.all(conn, "SELECT * FROM stock_items WHERE firm_id = %s ORDER BY commodity", firm_id)
        activity = await db.all(conn, "SELECT * FROM activity WHERE firm_id = %s ORDER BY seq DESC LIMIT 500", firm_id)
        notes = await db.all(conn, "SELECT * FROM notifications WHERE firm_id = %s AND (user_id IS NULL OR user_id = %s) ORDER BY created_at DESC LIMIT 200", firm_id, user_id)

    by_bill: dict[str, dict[str, list]] = defaultdict(lambda: {"items": [], "charges": [], "history": []})
    for i in items:
        by_bill[i["bill_id"]]["items"].append({"id": i["id"], "commodity": i["commodity"], "variety": i["variety"], "bags": _n(i["bags"]), "qty": _n(i["qty"]), "rate": _n(i["rate"])})
    for c in charges:
        by_bill[c["bill_id"]]["charges"].append({"id": c["id"], "label": c["label"], "kind": c["kind"], "value": _n(c["value"]), "sign": c["sign"]})
    for h in history:
        by_bill[h["bill_id"]]["history"].append({"at": _ts(h["at"]), "field": h["field"], "from": h["from_value"], "to": h["to_value"]})

    settings = firms.merged_settings(firm["settings"])
    demo_series = settings.pop("demoSeries", None)
    # The web app treats firm.cashOpening as *today's* opening: derive it.
    cash_today = calc.opening_on("cash", firm, bills, payments, t)
    upi_today = calc.opening_on("upi", firm, bills, payments, t)

    def bill_out(b: dict) -> dict:
        lines = by_bill[b["id"]]
        out = {
            "id": b["id"],
            "no": b["no"],
            "kind": b["kind"],
            "partyId": b["party_id"],
            "date": _ts(b["date"]),
            "items": lines["items"],
            "charges": lines["charges"],
            "mode": b["mode"],
            "status": b["status"],
            "source": b["source"],
            "createdBy": b["created_by_user"] or b["created_by"],
        }
        for key, val in (("paidNow", _n(b["paid_now"]) if b["paid_now"] is not None else None), ("paidNowMode", b["paid_now_mode"]), ("dueDate", _d(b["due_date"])),
                         ("vehicleNo", b["vehicle_no"]), ("notes", b["notes"]), ("upiRef", b["upi_ref"]), ("editedAt", _ts(b["edited_at"]))):
            if val is not None:
                out[key] = val
        if lines["history"]:
            out["history"] = lines["history"]
        return out

    def party_out(p: dict) -> dict:
        out = {
            "id": p["id"], "code": p["code"], "name": p["name"], "alias": p["alias"], "type": p["type"],
            "phone": p["phone"] or "", "whatsapp": p["whatsapp"] or p["phone"] or "", "city": p["city"],
            "creditDays": p["credit_days"], "opening": _n(p["opening"]), "openingDate": _d(p["opening_date"]), "since": _d(p["since"]),
        }
        for key, val in (("address", p["address"]), ("gstin", p["gstin"]), ("upiId", p["upi_id"]), ("email", p["email"]),
                         ("creditLimit", _n(p["credit_limit"]) if p["credit_limit"] is not None else None),
                         ("openingDue", _d(p["opening_due"])), ("openingNote", p["opening_note"])):
            if val is not None:
                out[key] = val
        return out

    return {
        "meta": {"today": t.isoformat(), "version": 2, "note": "Live data from the MandiKhata API"},
        "currentUserId": user_id,
        "firm": {
            "name": firm["name"], "shortName": firm["short_name"], "business": firm["business"], "mandi": firm["mandi"],
            "address": firm["address"], "phone": firm["phone"], "licenceNo": firm["licence_no"], "financialYear": firm["financial_year"],
            "upiId": firm["upi_id"], "cashOpening": _n(cash_today), "upiOpening": _n(upi_today),
        },
        "users": [public_user(u) for u in users],
        "parties": [party_out(p) for p in parties],
        "bills": [bill_out(b) for b in bills],
        "payments": [
            {k: v for k, v in {
                "id": p["id"], "no": p["no"], "partyId": p["party_id"], "date": _ts(p["date"]), "amount": _n(p["amount"]), "mode": p["mode"],
                "direction": p["direction"], "kind": p["kind"], "particulars": p["particulars"], "against": p["against"], "source": p["source"],
            }.items() if v is not None}
            for p in payments
        ],
        "trips": [
            {k: v for k, v in {
                "id": r["id"], "vehicleNo": r["vehicle_no"], "status": r["status"], "from": r["from_place"], "to": r["to_place"],
                "departure": _ts(r["departure"]) or "", "eta": _ts(r["eta"]) or "", "progress": r["progress"], "load": r["load"], "qty": _n(r["qty"]),
                "billNo": r["bill_no"], "driver": r["driver"], "driverPhone": r["driver_phone"], "freight": _n(r["freight"]),
                "freightPaid": r["freight_paid"], "transporterId": r["transporter_id"], "note": r["note"],
            }.items() if v is not None}
            for r in trips
        ],
        "stock": [
            {"id": s["id"], "commodity": s["commodity"], "hindi": s["hindi"], "variety": s["variety"], "stockQty": _n(s["stock_qty"]), "avgCost": _n(s["avg_cost"]),
             "rate": _n(s["rate"]), "rateChange": _n(s["rate_change"]), "daysInGodown": s["days_in_godown"], "avgDailySale": _n(s["avg_daily_sale"])}
            for s in stock
        ],
        "activity": [
            {k: v for k, v in {
                "id": str(a["id"]), "seq": a["seq"], "at": _ts(a["at"]), "source": a["source"], "kind": a["kind"], "who": a["who"], "title": a["title"],
                "detail": a["detail"], "quote": a["quote"], "status": a["status"], "href": a["href"],
            }.items() if v is not None}
            for a in activity
        ],
        "notifications": [
            {"id": n["id"], "kind": n["kind"], "tone": n["tone"], "tag": n["tag"], "title": n["title"], "detail": n["detail"], "at": _ts(n["created_at"]),
             "href": n["href"], "action": n["action"], "read": n["read_at"] is not None}
            for n in notes
        ],
        "series": demo_series or {"d7": _day_series(bills, t, 6), "d30": _day_series(bills, t, 29), "m12": _month_series(bills, t)},
        "settings": settings,
    }
