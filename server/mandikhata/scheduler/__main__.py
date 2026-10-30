"""Scheduler service: `python -m mandikhata.scheduler`.

Every TICK seconds it
  1. claims recurring schedules that are due (FOR UPDATE SKIP LOCKED, so running
     two schedulers never double-fires) and enqueues them with a deterministic
     job id (so a crash between enqueue and commit can't send twice), then moves
     next_run_at forward;
  2. claims reminders whose time has come and enqueues fire_reminder.
It does no real work itself — the worker does.
"""

from __future__ import annotations

import asyncio
import logging
import signal

from ..core import db, log
from ..core import redis as r
from ..core.config import settings
from ..core.dates import IST, now
from ..services import firms
from ..worker import queue

TICK = 15
logger = logging.getLogger("scheduler")


async def tick() -> tuple[int, int]:
    fired = reminded = 0
    async with db.tx() as conn:
        due = await db.all(conn, "SELECT * FROM schedules WHERE enabled AND next_run_at <= now() ORDER BY next_run_at LIMIT 50 FOR UPDATE SKIP LOCKED")
        for s in due:
            job_id = f"{s['job']}:{s['firm_id'] or 'sys'}:{s['next_run_at'].astimezone(IST):%Y%m%d%H%M}"
            kwargs = {"firm_id": s["firm_id"]} if s["firm_id"] else {}
            await queue.enqueue(s["job"], _job_id=job_id, **kwargs, **(s["params"] or {}))
            nxt = firms.next_run(s["every"], s["at_time"], s["weekday"], s["day_of_month"], now())
            await db.run(conn, "UPDATE schedules SET next_run_at = %s, last_run_at = now() WHERE id = %s", nxt, s["id"])
            fired += 1
        rems = await db.all(conn, "SELECT id FROM reminders WHERE status = 'pending' AND due_at <= now() LIMIT 100 FOR UPDATE SKIP LOCKED")
        for rem in rems:
            await queue.enqueue("fire_reminder", _job_id=f"rem:{rem['id']}", reminder_id=rem["id"])
            await db.run(conn, "UPDATE reminders SET status = 'queued' WHERE id = %s", rem["id"])
            reminded += 1
    await r.client().set("hb:scheduler", now().isoformat(), ex=TICK * 4)
    return fired, reminded


async def run() -> None:
    log.setup("scheduler", json_logs=settings().is_prod)
    await db.open_pool(max_size=2)
    async with db.tx() as conn:
        await firms.ensure_system_schedules(conn)
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:  # Windows
            pass
    logger.info("scheduler started (tick %ss)", TICK)
    try:
        while not stop.is_set():
            try:
                fired, reminded = await tick()
                if fired or reminded:
                    logger.info("enqueued %d scheduled job(s), %d reminder(s)", fired, reminded)
            except Exception:
                logger.exception("tick failed")
            try:
                await asyncio.wait_for(stop.wait(), timeout=TICK)
            except asyncio.TimeoutError:
                pass
    finally:
        await db.close_pool()
        await queue.close()
        await r.close()


if __name__ == "__main__":
    asyncio.run(run())
