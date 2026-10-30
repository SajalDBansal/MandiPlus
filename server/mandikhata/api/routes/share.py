"""/share — WhatsApp links (normal WhatsApp, tap Send) and email (sent by the worker)."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import EmailStr, Field

from ...core import db
from ...core.dates import span_from_query
from ...core.errors import Invalid, NotFound
from ...services import bills, books, reports, share
from ...services.common import Ctx
from ...worker.queue import enqueue
from ..deps import Model, ctx

router = APIRouter(prefix="/share", tags=["share"])


class EmailIn(Model):
    kind: Literal["statement", "sales", "purchase"]
    party_id: str | None = None
    email: EmailStr | None = None  # recipient. Default: the party's email (statements) or the owners (reports)
    range: str | None = None
    from_: str | None = Field(default=None, alias="from")
    to: str | None = None


def _span(request: Request, default: str | None):
    q = request.query_params
    if not (q.get("range") or q.get("from")) and default is None:
        return None
    s = span_from_query(q.get("range"), q.get("from"), q.get("to"), default=default or "today")
    return None if s.preset == "all" else s


@router.get("/whatsapp/bill/{no}", summary="WhatsApp link + message for a bill")
async def wa_bill(no: str, c: Ctx = Depends(ctx)):
    b = await bills.get(c.firm_id, no, with_impact=True)
    async with db.read() as conn:
        firm = await db.one(conn, "SELECT name FROM firms WHERE id = %s", c.firm_id)
    text = share.bill_message(b, b["party"], b["partySummary"]["balance"], firm["name"])
    return {"text": text, "url": share.wa_link(b["party"]["phone"], text), "phone": b["party"]["phone"]}


@router.get("/whatsapp/statement/{party_id}", summary="WhatsApp link + message for a statement or payment reminder (?reminder=true, ?range= / ?from=&to=)")
async def wa_statement(request: Request, party_id: str, reminder: bool = False, c: Ctx = Depends(ctx)):
    span = _span(request, None)
    async with db.read() as conn:
        st = await books.party_statement(conn, c.firm_id, party_id, span)
        firm = await db.one(conn, "SELECT name FROM firms WHERE id = %s", c.firm_id)
    text = share.statement_message(st["party"], st["summary"], firm["name"], span, reminder)
    return {"text": text, "url": share.wa_link(st["party"]["whatsapp"] or st["party"]["phone"], text), "phone": st["party"]["phone"]}


@router.get("/whatsapp/report/{kind}", summary="WhatsApp text for a sales / purchase report (to send to yourself)")
async def wa_report(request: Request, kind: Literal["sales", "purchase"], c: Ctx = Depends(ctx)):
    span = _span(request, "today")
    r = await reports.trade_report(c.firm_id, "sale" if kind == "sales" else "purchase", span)
    async with db.read() as conn:
        firm = await db.one(conn, "SELECT name FROM firms WHERE id = %s", c.firm_id)
    text = share.report_message(r, firm["name"])
    return {"text": text, "url": share.wa_link(None, text)}


@router.post("/email", status_code=202, summary="Email a statement or report (queued; the worker sends it through Resend)")
async def email(body: EmailIn, c: Ctx = Depends(ctx)):
    span = span_from_query(body.range, body.from_, body.to, default="today") if (body.range or body.from_) else None
    if body.kind == "statement":
        if not body.party_id:
            raise Invalid("partyId is needed for a statement")
        async with db.read() as conn:
            p = await db.one(conn, "SELECT email, name FROM parties WHERE firm_id = %s AND id = %s", c.firm_id, body.party_id)
        if not p:
            raise NotFound("Party not found")
        to = body.email or p["email"]
        if not to:
            raise Invalid(f"{p['name']} has no email. Add one or give an address.", code="party_email_required")
        job = await enqueue("email_statement", firm_id=c.firm_id, party_id=body.party_id, to=to, start=str(span.start) if span and span.preset != "all" else None, end=str(span.end) if span and span.preset != "all" else None)
    else:
        s = span or span_from_query(None, None, None, default="today")
        job = await enqueue("email_report", firm_id=c.firm_id, kind="sale" if body.kind == "sales" else "purchase", start=str(s.start), end=str(s.end), to=body.email)
    return {"queued": True, "jobId": job}
