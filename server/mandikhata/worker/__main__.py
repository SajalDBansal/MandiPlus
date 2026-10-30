"""Worker service: `python -m mandikhata.worker` — runs queued jobs (emails, reports, reminders)."""

from __future__ import annotations

from arq import run_worker

from ..core import db, log
from ..core import redis as r
from ..core.config import settings
from . import queue
from .jobs import FUNCTIONS


async def startup(ctx) -> None:
    await db.open_pool(max_size=5)


async def shutdown(ctx) -> None:
    await db.close_pool()
    await r.close()
    await queue.close()


class WorkerSettings:
    functions = FUNCTIONS
    queue_name = queue.QUEUE
    redis_settings = queue.redis_settings()
    on_startup = startup
    on_shutdown = shutdown
    max_jobs = 10
    job_timeout = 120
    max_tries = 5
    keep_result = 3600  # also keeps deterministic job ids "taken" for an hour (dedupe)
    health_check_interval = 30


def main() -> None:
    log.setup("worker", json_logs=settings().is_prod)
    # run_worker owns the event loop (the Worker binds to the loop it is created on).
    run_worker(WorkerSettings)


if __name__ == "__main__":
    main()
