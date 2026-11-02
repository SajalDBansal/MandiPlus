"""Voice agent worker (started by `python -m mandikhata.agent start`, see __main__.py).

Lives outside __main__ so the worker's child processes can import prewarm/entrypoint.

The browser gets a token from POST /agent/token (room + firm/user in signed
metadata), joins the room, and this worker is dispatched into it.

  Agent -> browser : text stream on topic "munim.ui"  (JSON UI events, see README)
  Browser -> agent : RPC "munim.action"  {action: submit_phone|confirm|cancel|dismiss_phone, …}
"""

from __future__ import annotations

import asyncio
import json
import logging
import os

from dotenv import load_dotenv

from ..core.config import ROOT

# LiveKit / Sarvam / inference SDKs read os.environ. In Docker the env_file sets it;
# on a laptop, load server/.env (never overriding variables that are already set).
load_dotenv(ROOT / ".env", override=False)

from livekit import rtc  # noqa: E402
from livekit.agents import AgentServer, AgentSession, JobContext, JobProcess, cli, room_io  # noqa: E402
from livekit.plugins import noise_cancellation, silero  # noqa: E402
from livekit.plugins.turn_detector.multilingual import MultilingualModel  # noqa: E402

from ..core import db, events, log
from ..core import redis as r
from ..core.config import settings
from . import voice
from .brain import Brain, Reply
from .munim import Munim, make_llm

logger = logging.getLogger("munim")
UI_TOPIC = "munim.ui"


def prewarm(proc: JobProcess) -> None:
    proc.userdata["vad"] = silero.VAD.load()


server = AgentServer(setup_fnc=prewarm)


async def _identity(ctx: JobContext) -> dict:
    """Firm and user come from metadata the API signed into the token / dispatch."""
    meta = {}
    for raw in (getattr(ctx.job, "metadata", "") or "",):
        try:
            meta.update(json.loads(raw) if raw else {})
        except json.JSONDecodeError:
            pass
    if not meta.get("firmId"):
        participant = await ctx.wait_for_participant()
        meta.update(json.loads(participant.metadata or "{}"))
    async with db.read() as conn:
        user = await db.one(conn, "SELECT id, firm_id, name, role, voice, disabled_at FROM users WHERE id = %s", meta.get("userId"))
    if not user or user["firm_id"] != meta.get("firmId") or user["disabled_at"] or not user["voice"]:
        raise PermissionError("voice not allowed for this user")
    return user


@server.rtc_session(agent_name=settings().agent_name)
async def entrypoint(ctx: JobContext) -> None:
    await db.open_pool(max_size=4)
    await ctx.connect()
    user = await _identity(ctx)
    brain = Brain(user["firm_id"], user["id"], user["name"], user["role"])

    async def send_ui(event: dict) -> None:
        if ctx.room.isconnected():
            await ctx.room.local_participant.send_text(json.dumps(event, ensure_ascii=False, default=str), topic=UI_TOPIC)

    agent = Munim(brain, ui=send_ui)
    terms = await brain.keyterms()
    if voice.stack() == "livekit":
        logger.info("voice stack livekit (stt %s, tts %s), %d keyterms", voice.FALLBACK_STT, voice.FALLBACK_TTS, len(terms))
    else:
        logger.info("voice stack %s (stt %s, tts %s/%s), %d keyterms", voice.stack(), voice.STT_MODEL, voice.TTS_MODEL, voice.TTS_SPEAKER, len(terms))
    session = AgentSession(
        vad=ctx.proc.userdata["vad"],
        stt=voice.make_stt(terms),
        llm=make_llm(),
        tts=voice.make_tts(),
        turn_handling={
            "turn_detection": MultilingualModel(),
            "endpointing": {"min_delay": float(os.getenv("ENDPOINT_MIN_DELAY", "0.3")), "max_delay": 2.5},
            "preemptive_generation": {"enabled": False},  # tools write to the DB: never run them speculatively
        },
    )
    if os.getenv("LOG_TRANSCRIPTS") == "1":  # debugging only: transcripts hold party names and amounts
        session.on("user_input_transcribed", lambda ev: ev.is_final and logger.info("heard: %s", ev.transcript))

    # Keep the party/commodity index fresh when anyone in the firm changes data.
    async def follow_changes() -> None:
        pubsub = r.client().pubsub()
        await pubsub.subscribe(events.channel(user["firm_id"]))
        try:
            async for msg in pubsub.listen():
                if msg.get("type") == "message":
                    brain.invalidate()
        finally:
            await pubsub.aclose()

    watcher = asyncio.create_task(follow_changes())
    ctx.add_shutdown_callback(lambda: _cancel(watcher))

    started = asyncio.Event()

    async def on_action(data: rtc.RpcInvocationData) -> str:
        try:
            msg = json.loads(data.payload or "{}")
        except json.JSONDecodeError:
            return json.dumps({"ok": False, "error": "bad json"})
        try:
            await asyncio.wait_for(started.wait(), 15)
        except TimeoutError:
            return json.dumps({"ok": False, "error": "Munim abhi taiyaar nahi hai, ek second baad boliye."})
        action = msg.get("action")
        session.interrupt()
        if action == "submit_phone":
            reply = await brain.give_phone(str(msg.get("phone") or ""), msg.get("partyId"))
        elif action == "confirm":
            reply = await brain.confirm()
        elif action in ("cancel", "dismiss_phone"):
            reply = await brain.cancel()
        elif action == "say":  # typed command from the AI panel
            brain.heard(str(msg.get("text") or ""))
            reply = await brain.fast(str(msg.get("text") or ""))
            if reply is None:
                session.generate_reply(user_input=str(msg.get("text") or ""))
                return json.dumps({"ok": True})
        else:
            return json.dumps({"ok": False, "error": f"unknown action {action}"})
        await agent.emit(reply)
        return json.dumps({"ok": True, "said": reply.say})

    nc = {"bvc": noise_cancellation.BVC, "nc": noise_cancellation.NC}.get(os.getenv("NOISE_CANCELLATION", "bvc"))
    # Register before starting: the browser may send a typed command the moment the agent joins.
    ctx.room.local_participant.register_rpc_method("munim.action", on_action)
    await session.start(agent=agent, room=ctx.room, room_options=room_io.RoomOptions(audio_input=room_io.AudioInputOptions(noise_cancellation=nc() if nc else None)))
    started.set()


async def _cancel(task: asyncio.Task) -> None:
    task.cancel()
