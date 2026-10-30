"""Enqueue background jobs (arq on Redis). Used by the API, the agent and the scheduler."""

from __future__ import annotations

import logging

from arq import ArqRedis, create_pool
from arq.connections import RedisSettings

from ..core.config import settings

log = logging.getLogger("queue")
QUEUE = "mandikhata:jobs"
_pool: ArqRedis | None = None


def redis_settings() -> RedisSettings:
    return RedisSettings.from_dsn(settings().redis_url)


async def pool() -> ArqRedis:
    global _pool
    if _pool is None:
        _pool = await create_pool(redis_settings(), default_queue_name=QUEUE)
    return _pool


async def enqueue(job: str, *, _job_id: str | None = None, _defer_by: float | None = None, **kwargs) -> str | None:
    """Queue a job. A repeated _job_id is ignored while the first one is queued/running (dedupe)."""
    j = await (await pool()).enqueue_job(job, _job_id=_job_id, _defer_by=_defer_by, _queue_name=QUEUE, **kwargs)
    if j is None:
        log.info("job %s (%s) already queued — skipped", job, _job_id)
        return None
    return j.job_id


async def close() -> None:
    global _pool
    if _pool is not None:
        await _pool.aclose()
        _pool = None
