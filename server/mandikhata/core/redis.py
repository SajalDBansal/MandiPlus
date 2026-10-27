"""One shared async Redis client per process (cache, rate limits, live events, job queue)."""

from __future__ import annotations

from redis.asyncio import Redis

from .config import settings

_client: Redis | None = None


def client() -> Redis:
    global _client
    if _client is None:
        _client = Redis.from_url(settings().redis_url, decode_responses=False, health_check_interval=30)
    return _client


async def close() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


async def hit_limit(key: str, limit: int, window_seconds: int) -> bool:
    """Fixed-window rate limit. True when the caller is over the limit."""
    r = client()
    k = f"rl:{key}"
    n = await r.incr(k)
    if n == 1:
        await r.expire(k, window_seconds)
    return n > limit
