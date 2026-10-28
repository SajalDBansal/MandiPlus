"""/me, /firm, /settings, /users, /dashboard, /agent/token."""

from __future__ import annotations

import json as _json
from datetime import timedelta

from fastapi import APIRouter, Depends, Request
from pydantic import EmailStr

from ...core import db, events, ids
from ...core.config import settings as app_settings
from ...core.errors import AppError, Forbidden, NotFound
from ...services import auth, firms, reports, snapshot
from ...services.common import log_activity
from ...services.common import Ctx
from ..deps import Model, cached, ctx, json, owner

router = APIRouter(tags=["account"])


@router.get("/me")
async def me(c: Ctx = Depends(ctx)):
    async with db.read() as conn:
        user = await db.one(conn, "SELECT * FROM users WHERE id = %s", c.user_id)
        if not user:
            raise NotFound("User not found")
        firm = await firms.get(conn, c.firm_id)
    return json({"user": auth.public_user(user), "firm": firms.public(firm), "settings": firms.merged_settings(firm["settings"])})


class FirmPatch(Model):
    name: str | None = None
    short_name: str | None = None
    business: str | None = None
    mandi: str | None = None
    address: str | None = None
    phone: str | None = None
    licence_no: str | None = None
    gstin: str | None = None
    upi_id: str | None = None
    financial_year: str | None = None
    cash_opening: float | None = None  # cash in hand today
    upi_opening: float | None = None


@router.patch("/firm")
async def update_firm(body: FirmPatch, c: Ctx = Depends(owner)):
    async with db.tx() as conn:
        firm = await firms.update(conn, c, body.data())
    await events.changed(c.firm_id, "firm", "updated")
    return json(firms.public(firm))


@router.get("/settings")
async def get_settings(c: Ctx = Depends(ctx)):
    async with db.read() as conn:
        return json(await firms.get_settings(conn, c.firm_id))


@router.patch("/settings", summary="Partial update; also turns automatic reports / alerts on or off")
async def patch_settings(body: dict, c: Ctx = Depends(owner)):
    async with db.tx() as conn:
        out = await firms.update_settings(conn, c, body)
    await events.changed(c.firm_id, "settings", "updated")
    return json(out)


@router.get("/users")
async def users(c: Ctx = Depends(ctx)):
    async with db.read() as conn:
        rows = await db.all(conn, "SELECT * FROM users WHERE firm_id = %s ORDER BY role DESC, created_at", c.firm_id)
    return json([auth.public_user(u) | {"lastLoginAt": u["last_login_at"], "disabled": u["disabled_at"] is not None} for u in rows])


class Invite(Model):
    name: str
    email: EmailStr
    phone: str
    role: str = "staff"


@router.post("/users", status_code=201, summary="Add a person to the firm (they log in with an email code)")
async def invite(body: Invite, c: Ctx = Depends(owner)):
    return json(await auth.invite(c, name=body.name, email=body.email, phone=body.phone, role=body.role if body.role in ("owner", "staff") else "staff"), 201)


@router.get("/dashboard")
async def dashboard(request: Request, c: Ctx = Depends(ctx)):
    return await cached(request, c, lambda: reports.dashboard(c.firm_id), ttl=60)


@router.post("/agent/token", summary="LiveKit token to talk to Munim (the room carries the firm and user)")
async def agent_token(c: Ctx = Depends(ctx)):
    s = app_settings()
    if not (s.livekit_url and s.livekit_api_key and s.livekit_api_secret):
        raise AppError("Voice is not set up on the server (LIVEKIT_* keys missing)", code="voice_unavailable", status=503)
    async with db.read() as conn:
        user = await db.one(conn, "SELECT voice, disabled_at FROM users WHERE id = %s AND firm_id = %s", c.user_id, c.firm_id)
        owner_only = (await firms.get_settings(conn, c.firm_id)).get("voiceOwnerOnly")
    if not user or user["disabled_at"] or not user["voice"] or (owner_only and not c.is_owner):
        raise Forbidden("Voice is switched off for your account. Ask the firm owner.", code="voice_not_allowed")
    from livekit import api as lk

    # A new room per call: LiveKit dispatches the agent only when a room is created, so reusing
    # one name lets a quick reconnect land in a room whose agent is already leaving.
    room = f"munim-{c.firm_id}-{c.user_id}-{ids.new('c', 8)}"
    meta = _json.dumps({"firmId": c.firm_id, "userId": c.user_id, "name": c.who, "role": c.role})
    token = (
        lk.AccessToken(s.livekit_api_key, s.livekit_api_secret)
        .with_identity(c.user_id)
        .with_name(c.who)
        .with_metadata(meta)
        .with_ttl(timedelta(hours=2))
        .with_grants(lk.VideoGrants(room_join=True, room=room, can_publish=True, can_subscribe=True, can_publish_data=True))
        .with_room_config(lk.RoomConfiguration(agents=[lk.RoomAgentDispatch(agent_name=s.agent_name, metadata=meta)]))
        .to_jwt()
    )
    return {"token": token, "url": s.livekit_url, "room": room, "uiTopic": "munim.ui", "rpcMethod": "munim.action"}


@router.get("/sync", summary="Everything the web app's store needs, in its own shapes (cached, ETag)")
async def sync(request: Request, c: Ctx = Depends(ctx)):
    return await cached(request, c, lambda: snapshot.snapshot(c.firm_id, c.user_id), ttl=120)


class ActivityIn(Model):
    kind: str
    title: str
    detail: str = ""
    quote: str | None = None
    status: str = "done"
    href: str | None = None
    source: str = "manual"


# Things only the browser knows happened (opened WhatsApp, read out a summary, made a PDF).
CLIENT_KINDS = {"share", "query", "report"}


@router.post("/activity", status_code=201, summary="Log a browser-side event (share / query / report)")
async def log_client_activity(body: ActivityIn, c: Ctx = Depends(ctx)):
    from ...core.errors import Invalid

    if body.kind not in CLIENT_KINDS:
        raise Invalid(f"Only {', '.join(sorted(CLIENT_KINDS))} can be logged from the app; the server logs the rest itself")
    async with db.tx() as conn:
        await log_activity(conn, c, body.kind, body.title[:200], body.detail[:500], status=body.status if body.status in ("done", "waiting", "undone") else "done", href=body.href, source=body.source if body.source in ("voice", "manual", "auto") else "manual")
    await events.changed(c.firm_id, "activity", "created")
    return {"ok": True}
