"""/stock, /trips, /activity, /notifications, /reminders."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Request
from pydantic import Field

from ...core.dates import span_from_query
from ...services import ops, stock
from ...services.common import Ctx
from ..deps import Model, cached, ctx, json

router = APIRouter(tags=["operations"])


class Rates(Model):
    rates: dict[str, float]  # {"Wheat": 2460, "Chana": 5450}


class TripIn(Model):
    id: str | None = None
    vehicle_no: str | None = None
    status: str | None = None
    from_: str | None = Field(default=None, alias="from")
    to: str | None = None
    departure: str | None = None
    eta: str | None = None
    progress: int | None = None
    load: str | None = None
    qty: float | None = None
    bill_no: str | None = None
    driver: str | None = None
    driver_phone: str | None = None
    freight: float | None = None
    freight_paid: str | None = None
    transporter_id: str | None = None
    note: str | None = None


class ReadIn(Model):
    ids: list[str] | None = None


class ReminderIn(Model):
    due_at: datetime
    note: str
    party_id: str | None = None
    channel: str = "app"


@router.get("/stock")
async def list_stock(request: Request, c: Ctx = Depends(ctx)):
    return await cached(request, c, lambda: stock.list_(c.firm_id))


@router.put("/stock/rates", summary="Today's mandi rates")
async def set_rates(body: Rates, c: Ctx = Depends(ctx)):
    return json(await stock.update_rates(c, body.rates))


@router.get("/trips")
async def list_trips(request: Request, c: Ctx = Depends(ctx)):
    return await cached(request, c, lambda: ops.trips(c.firm_id))


@router.post("/trips", status_code=201)
async def create_trip(body: TripIn, c: Ctx = Depends(ctx)):
    return json(await ops.create_trip(c, body.data()), 201)


@router.patch("/trips/{trip_id}")
async def update_trip(trip_id: str, body: TripIn, c: Ctx = Depends(ctx)):
    return json(await ops.update_trip(c, trip_id, body.data()))


@router.get("/activity", summary="Activity log for a date range (default: last 7 days)")
async def activity(request: Request, source: str | None = None, kind: str | None = None, q: str | None = None, c: Ctx = Depends(ctx)):
    p = request.query_params
    span = span_from_query(p.get("range"), p.get("from"), p.get("to"), default="7d")
    return await cached(request, c, lambda: ops.activity(c.firm_id, span=span, source=source, kind=kind, q=q))


@router.get("/notifications")
async def notifications(unread: bool = False, c: Ctx = Depends(ctx)):
    return json(await ops.notifications(c.firm_id, c.user_id, unread_only=unread))


@router.post("/notifications/read", summary="Mark some (ids) or all as read")
async def mark_read(body: ReadIn | None = None, c: Ctx = Depends(ctx)):
    return {"updated": await ops.mark_read(c, body.ids if body else None)}


@router.get("/reminders")
async def reminders(status: str | None = "pending", c: Ctx = Depends(ctx)):
    return json(await ops.reminders(c.firm_id, status=status))


@router.post("/reminders", status_code=201)
async def create_reminder(body: ReminderIn, c: Ctx = Depends(ctx)):
    return json(await ops.create_reminder(c, due_at=body.due_at, note=body.note, party_id=body.party_id, channel=body.channel), 201)


@router.delete("/reminders/{reminder_id}", status_code=204)
async def cancel_reminder(reminder_id: str, c: Ctx = Depends(ctx)):
    await ops.cancel_reminder(c, reminder_id)
