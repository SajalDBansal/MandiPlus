"""/ledgers (cash, UPI, udhaar books) and /reports — all take ?range= or ?from=&to=."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Request

from ...core import db
from ...core.dates import span_from_query
from ...services import books, reports
from ...services.common import Ctx
from ..deps import cached, ctx

router = APIRouter(tags=["ledgers & reports"])


async def _span(request: Request, c: Ctx, default: str):
    q = request.query_params
    earliest = None
    if q.get("range") == "all":
        async with db.read() as conn:
            earliest = await books.earliest_day(conn, c.firm_id)
    return span_from_query(q.get("range"), q.get("from"), q.get("to"), default=default, earliest=earliest)


@router.get("/ledgers/{account}", summary="Cash / UPI book with derived opening balance, or the udhaar book")
async def ledger(request: Request, account: Literal["cash", "upi", "udhaar"], c: Ctx = Depends(ctx)):
    span = await _span(request, c, "today")

    async def produce():
        async with db.read() as conn:
            return await books.account_book(conn, c.firm_id, account, span) | {"period": span.as_dict()}

    return await cached(request, c, produce)


@router.get("/reports/{kind}", summary="Sales or purchase report for a date range")
async def trade_report(request: Request, kind: Literal["sales", "purchase"], c: Ctx = Depends(ctx)):
    span = await _span(request, c, "today")
    k = "sale" if kind == "sales" else "purchase"
    return await cached(request, c, lambda: _report(c.firm_id, k, span))


async def _report(firm_id: str, kind: str, span):
    return await reports.trade_report(firm_id, kind, span) | {"period": span.as_dict()}
