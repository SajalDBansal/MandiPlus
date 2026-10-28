"""/parties, /outstanding."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Request
from pydantic import EmailStr

from ...core import db
from ...core.dates import span_from_query
from ...services import books, parties
from ...services.common import Ctx
from ..deps import Model, cached, ctx, json

router = APIRouter(tags=["parties"])


class PartyIn(Model):
    id: str | None = None
    code: str | None = None
    name: str
    alias: str | None = None
    type: str = "buyer"
    phone: str | None = None
    whatsapp: str | None = None
    email: EmailStr | None = None
    city: str | None = None
    address: str | None = None
    gstin: str | None = None
    upi_id: str | None = None
    credit_limit: float | None = None
    credit_days: int | None = None
    opening: float | None = None
    opening_date: date | None = None
    opening_note: str | None = None


class PartyPatch(Model):
    name: str | None = None
    alias: str | None = None
    type: str | None = None
    phone: str | None = None
    whatsapp: str | None = None
    email: EmailStr | None = None
    city: str | None = None
    address: str | None = None
    gstin: str | None = None
    upi_id: str | None = None
    credit_limit: float | None = None
    credit_days: int | None = None


class PhoneIn(Model):
    phone: str


@router.get("/parties", summary="All parties with balance, dues and ageing")
async def list_parties(request: Request, type: str | None = None, q: str | None = None, c: Ctx = Depends(ctx)):
    return await cached(request, c, lambda: parties.list_with_summaries(c.firm_id, type_=type, q=q))


@router.post("/parties", status_code=201)
async def create_party(body: PartyIn, c: Ctx = Depends(ctx)):
    data = body.data()
    if "openingDate" in data and data["openingDate"]:
        data["openingDate"] = data["openingDate"].isoformat()
    return json(await parties.create(c, data), 201)


@router.get("/parties/{party_id}", summary="Party khata: details, summary and ledger (optionally for a date range)")
async def party_khata(request: Request, party_id: str, range: str | None = None, from_: str | None = None, to: str | None = None, c: Ctx = Depends(ctx)):
    from_ = from_ or request.query_params.get("from")

    async def produce():
        async with db.read() as conn:
            span = span_from_query(range, from_, to, default="all", earliest=None) if (range or from_) else None
            if span and span.preset == "all":
                span = None
            return await books.party_statement(conn, c.firm_id, party_id, span)

    return await cached(request, c, produce)


@router.patch("/parties/{party_id}")
async def update_party(party_id: str, body: PartyPatch, c: Ctx = Depends(ctx)):
    return json(await parties.update(c, party_id, body.data()))


@router.put("/parties/{party_id}/phone", summary="Add the mobile number (needed before udhaar)")
async def set_phone(party_id: str, body: PhoneIn, c: Ctx = Depends(ctx)):
    return json(await parties.set_phone(c, party_id, body.phone))


@router.delete("/parties/{party_id}", status_code=204)
async def archive_party(party_id: str, c: Ctx = Depends(ctx)):
    await parties.archive(c, party_id)


@router.get("/outstanding", summary="Debtors and creditors with ageing")
async def outstanding(request: Request, c: Ctx = Depends(ctx)):
    async def produce():
        async with db.read() as conn:
            return books.outstanding(await books.load(conn, c.firm_id))

    return await cached(request, c, produce)
