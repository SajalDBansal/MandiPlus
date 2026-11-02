"""Background jobs and the scheduler (jobs run directly; the scheduler enqueues into Redis)."""

from datetime import timedelta

from mandikhata.core import db
from mandikhata.core.dates import now
from mandikhata.services.common import Ctx
from mandikhata.services import ops
from mandikhata.worker import jobs


async def test_due_reminders_creates_alerts_and_email(demo):
    out = await jobs.due_reminders({"job_id": "t1"}, firm_id=demo)
    assert "overdue" in out
    async with db.read() as conn:
        n = await db.val(conn, "SELECT count(*) FROM notifications WHERE firm_id = %s AND tag = 'Payment due'", demo)
        mail = await db.one(conn, "SELECT status, template FROM email_log ORDER BY id DESC LIMIT 1")
        run = await db.one(conn, "SELECT status FROM job_runs WHERE job = 'due_reminders' ORDER BY id DESC LIMIT 1")
    assert n >= 5 and mail == {"status": "logged", "template": "due_digest"} and run["status"] == "ok"
    # Running again the same day does not duplicate alerts.
    await jobs.due_reminders({"job_id": "t2"}, firm_id=demo)
    async with db.read() as conn:
        assert await db.val(conn, "SELECT count(*) FROM notifications WHERE firm_id = %s AND tag = 'Payment due'", demo) == n


async def test_daily_report_job(demo):
    await jobs.daily_report({"job_id": "t3"}, firm_id=demo)
    async with db.read() as conn:
        n = await db.one(conn, "SELECT title FROM notifications WHERE firm_id = %s AND tag = 'Report'", demo)
    assert "4,96,537" in n["title"]


async def test_scheduler_enqueues_due_jobs_once(demo):
    from mandikhata.scheduler.__main__ import tick
    from mandikhata.worker import queue

    async with db.tx() as conn:
        await db.run(conn, "UPDATE schedules SET next_run_at = now() - interval '1 minute' WHERE firm_id = %s AND job = 'due_reminders'", demo)
    rem = await ops.create_reminder(Ctx(demo, "u_demo0", "Sajal"), due_at=now() + timedelta(seconds=1), note="Ramesh ko call karna")
    async with db.tx() as conn:
        await db.run(conn, "UPDATE reminders SET due_at = now() - interval '1 second' WHERE id = %s", rem["id"])
    fired, reminded = await tick()
    assert fired >= 1 and reminded == 1
    fired2, reminded2 = await tick()
    assert fired2 == 0 and reminded2 == 0  # next_run_at moved forward; reminder is queued
    pool = await queue.pool()
    queued = {j.function for j in await pool.queued_jobs(queue_name=queue.QUEUE)}
    assert {"due_reminders", "fire_reminder"} <= queued
    await jobs.fire_reminder({"job_id": "t4"}, reminder_id=rem["id"])
    async with db.read() as conn:
        assert await db.val(conn, "SELECT status FROM reminders WHERE id = %s", rem["id"]) == "done"
    await queue.close()
