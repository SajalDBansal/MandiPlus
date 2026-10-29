"""/bills and /payments."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Header, Request

from ...core.dates import span_from_query
from ...services import bills, payments
from ...services.common import Ctx
from ..deps import Model, cached, ctx, json

router = APIRouter(tags=["bills"])


class Item(Model):
    commodity: str
    variety: str = ""
    bags: float = 0
    qty: float
    rate: float


class Charge(Model):
    label: str
    kind: Literal["percent", "perQtl", "flat"]
    value: float
    sign: int = 1


class BillIn(Model):
    id: str | None = None  # the client's id / number (optimistic UI); used when free
    no: str | None = None
    kind: Literal["sale", "purchase"] = "sale"
    party_id: str
    items: list[Item]
    charges: list[Charge] | None = None  # omitted = the firm's default charges
    mode: Literal["cash", "upi", "udhaar"] = "cash"
    paid_now: float | None = None
    paid_now_mode: Literal["cash", "upi"] | None = None
    due_date: str | None = None
    date: str | None = None
    status: Literal["draft", "saved"] = "saved"
    upi_ref: str | None = None
    vehicle_no: str | None = None
    notes: str | None = None
    source: Literal["voice", "manual"] | None = None  # bills made by the app's voice assistant


class BillPatch(Model):
    party_id: str | None = None
    items: list[Item] | None = None
    charges: list[Charge] | None = None
    mode: Literal["cash", "upi", "udhaar"] | None = None
    paid_now: float | None = None
    paid_now_mode: Literal["cash", "upi"] | None = None
    due_date: str | None = None
    upi_ref: str | None = None
    vehicle_no: str | None = None
    notes: str | None = None


class CancelIn(Model):
    reason: str = ""


class PaymentIn(Model):
    id: str | None = None
    no: str | None = None
    party_id: str | None = None
    amount: float
    mode: Literal["cash", "upi"] = "cash"
    direction: Literal["in", "out"] = "in"
    kind: Literal["receipt", "payment", "expense"] | None = None
    particulars: str | None = None
    against: str | None = None
    date: str | None = None
    source: Literal["voice", "manual"] | None = None


@router.get("/bills", summary="Bills register (filters + date range + paging)")
async def list_bills(
    request: Request,
    type: str | None = None,
    mode: str | None = None,
    source: str | None = None,
    status: str = "active",
    q: str | None = None,
    range: str | None = None,
    to: str | None = None,
    limit: int = 100,
    offset: int = 0,
    c: Ctx = Depends(ctx),
):
    from_ = request.query_params.get("from")
    span = span_from_query(range, from_, to) if (range or from_) else None
    return await cached(request, c, lambda: bills.list_(c.firm_id, kind=type, mode=mode, source=source, status=status, q=q, span=span, limit=limit, offset=offset))


@router.post("/bills", status_code=201, summary="Create a bill. Send Idempotency-Key to make retries safe. 422 party_phone_required for udhaar without a mobile number.")
async def create_bill(body: BillIn, c: Ctx = Depends(ctx), idempotency_key: str | None = Header(default=None)):
    return json(await bills.create(c, body.data(), idempotency_key=idempotency_key), 201)


@router.get("/bills/next-no")
async def next_no(kind: Literal["sale", "purchase"] = "sale", c: Ctx = Depends(ctx)):
    return {"no": await bills.next_no(c.firm_id, kind)}


@router.get("/bills/{no}", summary="A bill with items, charges, history and the party's balance impact")
async def get_bill(request: Request, no: str, c: Ctx = Depends(ctx)):
    return await cached(request, c, lambda: bills.get(c.firm_id, no, with_impact=True))


@router.patch("/bills/{no}")
async def update_bill(no: str, body: BillPatch, c: Ctx = Depends(ctx)):
    return json(await bills.update(c, no, body.data()))


@router.post("/bills/{no}/confirm", summary="Save a draft (idempotent)")
async def confirm_bill(no: str, c: Ctx = Depends(ctx)):
    return json(await bills.confirm(c, no))


@router.post("/bills/{no}/cancel")
async def cancel_bill(no: str, body: CancelIn | None = None, c: Ctx = Depends(ctx)):
    return json(await bills.cancel(c, no, body.reason if body else ""))


@router.get("/payments")
async def list_payments(request: Request, party_id: str | None = None, kind: str | None = None, range: str | None = None, to: str | None = None, c: Ctx = Depends(ctx)):
    from_ = request.query_params.get("from")
    span = span_from_query(range, from_, to) if (range or from_) else None
    return await cached(request, c, lambda: payments.list_(c.firm_id, span=span, party_id=party_id, kind=kind))


@router.post("/payments", status_code=201, summary="Receipt, payment or expense (Idempotency-Key supported)")
async def create_payment(body: PaymentIn, c: Ctx = Depends(ctx), idempotency_key: str | None = Header(default=None)):
    return json(await payments.create(c, body.data(), idempotency_key=idempotency_key), 201)
