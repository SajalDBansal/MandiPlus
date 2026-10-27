"""Firm-scoped response cache.

Every cached value lives under `c:{firm}:{version}:{key}`. Any write in a firm
bumps `cv:{firm}` (see events.changed), which makes all of that firm's cached
entries unreachable at once — O(1) invalidation, no key scanning, and a stale
read is impossible after a write. Entries also expire after a short TTL.
"""

from __future__ import annotations

import hashlib
import logging
from typing import Awaitable, Callable

import orjson

from . import redis as r
from .config import settings
from .jsonx import dumps

log = logging.getLogger("cache")


def _ver_key(firm_id: str) -> str:
    return f"cv:{firm_id}"


async def version(firm_id: str) -> bytes:
    v = await r.client().get(_ver_key(firm_id))
    return v or b"0"


async def bump(firm_id: str) -> None:
    await r.client().incr(_ver_key(firm_id))


async def get_or_set(firm_id: str, key: str, produce: Callable[[], Awaitable[object]], ttl: int | None = None) -> bytes:
    """Return the JSON bytes for `key`, computing and storing them on a miss."""
    client = r.client()
    try:
        ver = await version(firm_id)
        full = f"c:{firm_id}:{ver.decode()}:{key}"
        hit = await client.get(full)
        if hit is not None:
            return hit
    except Exception:  # Redis down: serve uncached rather than fail
        log.warning("cache unavailable, serving uncached %s", key)
        return dumps(await produce())
    body = dumps(await produce())
    try:
        await client.set(full, body, ex=ttl or settings().cache_ttl_seconds)
    except Exception:
        pass
    return body


def etag(body: bytes) -> str:
    return '"' + hashlib.blake2b(body, digest_size=12).hexdigest() + '"'


def loads(body: bytes):
    return orjson.loads(body)
