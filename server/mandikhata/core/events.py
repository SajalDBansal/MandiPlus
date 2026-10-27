"""Change events.

After a write commits, call `changed(firm, entity, ...)`. It:
  1. bumps the firm's cache version (all cached reads for the firm go stale), and
  2. publishes a small event on Redis `ev:{firm}` — the API streams it to open
     browsers (Server-Sent Events) and the voice agent uses it to refresh its
     party index.
"""

from __future__ import annotations

import logging
import time

from . import cache
from . import redis as r
from .jsonx import dumps

log = logging.getLogger("events")


def channel(firm_id: str) -> str:
    return f"ev:{firm_id}"


async def changed(firm_id: str, entity: str, action: str = "changed", ref: str | None = None, **extra) -> None:
    try:
        await cache.bump(firm_id)
        payload = {"entity": entity, "action": action, "ref": ref, "at": time.time(), **extra}
        await r.client().publish(channel(firm_id), dumps(payload))
    except Exception:  # never fail a committed write because Redis is unavailable
        log.exception("could not publish change event")
