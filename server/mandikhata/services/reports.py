"""Dashboard numbers and sales / purchase reports for any date range."""

from __future__ import annotations

from datetime import timedelta

from ..core import db
from ..core.dates import Span, today
from ..domain import calc
from . import bills as bills_svc
from . import books


async def trade_report(firm_id: str, kind: str, span: Span) -> dict:
    async with db.read() as conn:
        data = await books.load(conn, firm_id)
        chosen = [b["id"] for b in data["bills"] if b["kind"] == kind and b["status"] == "saved" and span.contains(b["date"])]
        items = await bills_svc.items_for(conn, chosen)
    names = {p["id"]: p["name"] for p in data["parties"]}
    return calc.trade_report(kind, data["bills"], items, data["payments"], names, span)


async def dashboard(firm_id: str) -> dict:
    t = today()
    async with db.read() as conn:
        data = await books.load(conn, firm_id)
        firm = await db.one(conn, "SELECT cash_opening, upi_opening, opening_date FROM firms WHERE id = %s", firm_id)
        stock_rows = await db.all(conn, "SELECT commodity, stock_qty, avg_cost FROM stock_items WHERE firm_id = %s", firm_id)
        trips = await db.all(conn, "SELECT status, freight FROM trips WHERE firm_id = %s", firm_id)
        unread = await db.val(conn, "SELECT count(*) FROM notifications WHERE firm_id = %s AND read_at IS NULL", firm_id)
    today_span = Span(t, t, "today")
    last_week = Span(t - timedelta(days=7), t - timedelta(days=7))
    out = books.outstanding(data)
    stats = calc.day_stats(data["bills"], data["payments"], today_span)
    prev = calc.day_stats(data["bills"], data["payments"], last_week)
    cash_open = calc.opening_on("cash", firm, data["bills"], data["payments"], t)
    upi_open = calc.opening_on("upi", firm, data["bills"], data["payments"], t)
    return {
        "today": t,
        "stats": stats,
        "salesVsLastWeek": (round((stats["salesTotal"] - prev["salesTotal"]) / prev["salesTotal"] * 100) if prev["salesTotal"] else None),
        "outstanding": {k: out[k] for k in ("receivable", "payable", "net", "aging", "overdueReceivable", "overduePayable")},
        "debtorsCount": len(out["debtors"]),
        "creditorsCount": len(out["creditors"]),
        "topDebtors": out["debtors"][:5],
        "topCreditors": out["creditors"][:5],
        "openings": {"cash": cash_open, "upi": upi_open},
        "stock": {"qty": sum(r["stock_qty"] for r in stock_rows), "value": sum(r["stock_qty"] * r["avg_cost"] for r in stock_rows)},
        "trips": {"total": len(trips), "transit": sum(1 for r in trips if r["status"] == "transit"), "freight": sum(r["freight"] for r in trips)},
        "drafts": [{"no": b["no"], "partyId": b["party_id"], "total": b["total"]} for b in data["bills"] if b["status"] == "draft"],
        "unreadNotifications": unread,
        "series": {"d7": calc.series(data["bills"], t, 7), "d30": calc.series(data["bills"], t, 30)},
    }
