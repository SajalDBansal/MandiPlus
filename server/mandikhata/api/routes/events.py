"""/events — Server-Sent Events: tells open browsers "bills changed" so they refetch.

The browser: new EventSource(`${API}/events?token=${accessToken}`)
"""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from ...core import events
from ...core import redis as r
from ...services.common import Ctx
from ..deps import ctx

router = APIRouter(tags=["live"])


@router.get("/events")
async def stream(request: Request, c: Ctx = Depends(ctx)):
    async def gen():
        pubsub = r.client().pubsub()
        await pubsub.subscribe(events.channel(c.firm_id))
        try:
            yield b"retry: 5000\nevent: ready\ndata: {}\n\n"
            while not await request.is_disconnected():
                msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=15)
                if msg and msg.get("type") == "message":
                    yield b"event: change\ndata: " + msg["data"] + b"\n\n"
                else:
                    yield b": keep-alive\n\n"
                await asyncio.sleep(0)
        finally:
            await pubsub.unsubscribe()
            await pubsub.aclose()

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
