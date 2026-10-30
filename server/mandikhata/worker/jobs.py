"""Background jobs. Each takes arq's `ctx` first and is safe to retry.

Emails go out through Resend (services/mail.py). Anything that can't be
automated over normal WhatsApp becomes an in-app notification with a one-tap
"Send on WhatsApp" link instead.
"""

from __future__ import annotations

import functools
import logging
from datetime import date

from arq import Retry

from ..core import db, events
from ..core.config import settings
from ..core.dates import Span, now, preset, today
from ..core.money import inr
from ..domain import calc
from ..services import books, mail, reports
from ..services import stock as stock_svc
from ..services.common import notify

log = logging.getLogger("jobs")


def recorded(fn):
    """Write a job_runs row for every run (ok / failed / skipped)."""

    @functools.wraps(fn)
    async def wrapper(ctx, *args, **kwargs):
        started = now()
        status, detail = "ok", ""
        try:
            result = await fn(ctx, *args, **kwargs)
            if isinstance(result, str):
                detail = result
                if result.startswith("skip"):
                    status = "skipped"
                elif result.startswith("failed"):
                    status = "failed"
            return result
        except Retry:
            status, detail = "failed", "will retry"
            raise
        except Exception as e:
            status, detail = "failed", f"{type(e).__name__}: {e}"[:500]
            raise
        finally:
            try:
                async with db.tx() as conn:
                    await db.run(
                        conn,
                        "INSERT INTO job_runs (job, job_id, firm_id, status, detail, started_at) VALUES (%s, %s, %s, %s, %s, %s)",
                        fn.__name__,
                        ctx.get("job_id", "-"),
                        kwargs.get("firm_id"),
                        status,
                        detail,
                        started,
                    )
            except Exception:
                log.exception("could not record job run")

    return wrapper


async def _owners(conn: db.Conn, firm_id: str) -> list[dict]:
    return await db.all(conn, "SELECT id, name, email FROM users WHERE firm_id = %s AND role = 'owner' AND disabled_at IS NULL", firm_id)


async def _firm(conn: db.Conn, firm_id: str) -> dict:
    return await db.one(conn, "SELECT id, name, settings FROM firms WHERE id = %s", firm_id)


# ------------------------------------------------------------------ email


@recorded
async def send_email(ctx, *, to: str, subject: str, html: str, template: str, firm_id: str | None = None, text: str | None = None) -> str:
    try:
        return await mail.send(to, subject, html, template=template, firm_id=firm_id, text=text)
    except mail.EmailCapReached:
        if firm_id:
            async with db.tx() as conn:
                await notify(conn, firm_id, "system", "Email limit reached for today", f"“{subject}” was not emailed. It will work again tomorrow.", tone="brand", tag="Email", dedupe_key=f"cap:{date.today()}")
        return "skipped: daily email cap"
    except mail.EmailRejected as e:
        # Bad key / unverified domain: tell the owner in the app instead of retrying.
        if firm_id:
            async with db.tx() as conn:
                await notify(conn, firm_id, "system", "Email could not be sent", f"“{subject}” — {str(e)[:160]}. Check the email settings (Resend key / domain).", tone="danger", tag="Email", dedupe_key=f"mailfail:{date.today()}")
        return f"failed: rejected by provider ({str(e)[:120]})"
    except RuntimeError:
        tries = ctx.get("job_try", 1)
        if tries < 5:
            raise Retry(defer=30 * tries)  # 30s, 60s, 90s, 120s
        raise


async def _email_owners(firm_id: str, subject: str, html: str, template: str, to: str | None = None) -> int:
    async with db.read() as conn:
        recipients = [to] if to else [o["email"] for o in await _owners(conn, firm_id)]
    for r in recipients:
        await send_email({"job_id": "inline"}, to=r, subject=subject, html=html, template=template, firm_id=firm_id)
    return len(recipients)


@recorded
async def email_report(ctx, *, firm_id: str, kind: str = "sale", start: str | None = None, end: str | None = None, to: str | None = None) -> str:
    span = Span(date.fromisoformat(start), date.fromisoformat(end)) if start and end else preset("today")
    r = await reports.trade_report(firm_id, kind, span)
    async with db.read() as conn:
        firm = await _firm(conn, firm_id)
    subject, html = mail.trade_report(firm["name"], r, settings().app_url, f"from={span.start}&to={span.end}")
    n = await _email_owners(firm_id, subject, html, f"report_{kind}", to)
    return f"{kind} report {span.label()} to {n}"


@recorded
async def email_statement(ctx, *, firm_id: str, party_id: str, to: str, start: str | None = None, end: str | None = None) -> str:
    span = Span(date.fromisoformat(start), date.fromisoformat(end)) if start and end else None
    async with db.read() as conn:
        st = await books.party_statement(conn, firm_id, party_id, span)
        firm = await _firm(conn, firm_id)
    q = f"from={span.start}&to={span.end}" if span else ""
    subject, html = mail.statement(firm["name"], st["party"]["name"], st["summary"], st, st["period"]["label"], settings().app_url, party_id, q)
    await send_email({"job_id": "inline"}, to=to, subject=subject, html=html, template="statement", firm_id=firm_id)
    return f"statement {st['party']['name']} to {to}"


# ------------------------------------------------------------------ scheduled


@recorded
async def daily_report(ctx, *, firm_id: str) -> str:
    t = today()
    span = Span(t, t, "today")
    r = await reports.trade_report(firm_id, "sale", span)
    async with db.tx() as conn:
        firm = await _firm(conn, firm_id)
        await notify(conn, firm_id, "report", f"Daily report · {inr(r['total'])} sales", f"{r['count']} bills · purchase {inr(r['otherTotal'])}", tone="success", tag="Report", href=f"/documents/report/sales?range=today", action="Open report", dedupe_key=f"daily:{t}")
    subject, html = mail.trade_report(firm["name"], r, settings().app_url, "range=today")
    await _email_owners(firm_id, subject, html, "daily_report")
    await events.changed(firm_id, "notification", "created")
    return f"daily report {t}"


@recorded
async def weekly_report(ctx, *, firm_id: str) -> str:
    span = preset("7d")
    r = await reports.trade_report(firm_id, "sale", span)
    async with db.read() as conn:
        firm = await _firm(conn, firm_id)
    subject, html = mail.trade_report(firm["name"], r, settings().app_url, "range=7d")
    await _email_owners(firm_id, subject, html, "weekly_report")
    return f"weekly report {span.label()}"


@recorded
async def monthly_report(ctx, *, firm_id: str) -> str:
    span = preset("lastMonth")
    r = await reports.trade_report(firm_id, "sale", span)
    async with db.read() as conn:
        firm = await _firm(conn, firm_id)
    subject, html = mail.trade_report(firm["name"], r, settings().app_url, "range=lastMonth")
    await _email_owners(firm_id, subject, html, "monthly_report")
    return f"monthly report {span.label()}"


@recorded
async def due_reminders(ctx, *, firm_id: str) -> str:
    """Overdue and due-today parties → one in-app alert each (with a WhatsApp link) + an email digest."""
    t = today()
    async with db.read() as conn:
        data = await books.load(conn, firm_id)
        firm = await _firm(conn, firm_id)
    out = books.outstanding(data)
    overdue, due_today = [], []
    for s in out["debtors"]:
        st = calc.due_status(s, t)
        row = {"id": s["party"]["id"], "name": s["party"]["name"], "label": st["label"], "amount": s["overdue"] or (s["nextDue"] or {}).get("amount", 0)}
        if st["key"] == "over":
            overdue.append(row)
        elif st["label"] == "Due today":
            due_today.append(row)
    if not overdue and not due_today:
        return "skip: nothing due"
    async with db.tx() as conn:
        for r in overdue + due_today:
            await notify(
                conn,
                firm_id,
                "payment",
                f"{r['name']} · {r['label']}",
                f"{inr(r['amount'])} to collect",
                tone="danger" if r in overdue else "brand",
                tag="Payment due",
                href=f"/share?kind=reminder&party={r['id']}",
                action="Send WhatsApp reminder",
                dedupe_key=f"due:{r['id']}:{t}",
            )
    subject, html = mail.due_digest(firm["name"], overdue, due_today, settings().app_url)
    await _email_owners(firm_id, subject, html, "due_digest")
    await events.changed(firm_id, "notification", "created")
    return f"{len(overdue)} overdue, {len(due_today)} due today"


@recorded
async def stock_check(ctx, *, firm_id: str) -> str:
    async with db.read() as conn:
        low = await stock_svc.low_stock(conn, firm_id)
        firm = await _firm(conn, firm_id)
    if not low:
        return "skip: stock ok"
    async with db.tx() as conn:
        for i in low:
            await notify(conn, firm_id, "stock", f"{i['commodity']} running low", f"{i['stock_qty']} qtl · about {i['days_left']} days left", tone="brand", tag="Stock", href="/stock", action="Open stock", dedupe_key=f"stock:{i['commodity']}:{today()}")
    subject, html = mail.low_stock(firm["name"], low, settings().app_url)
    await _email_owners(firm_id, subject, html, "low_stock")
    await events.changed(firm_id, "notification", "created")
    return f"{len(low)} low"


@recorded
async def fire_reminder(ctx, *, reminder_id: str) -> str:
    async with db.tx() as conn:
        r = await db.one(conn, "SELECT r.*, p.name AS party_name, f.name AS firm_name FROM reminders r JOIN firms f ON f.id = r.firm_id LEFT JOIN parties p ON p.id = r.party_id WHERE r.id = %s FOR UPDATE OF r", reminder_id)
        if not r or r["status"] == "done" or r["status"] == "cancelled":
            return "skip: already handled"
        href = f"/parties/{r['party_id']}" if r["party_id"] else "/notifications"
        await notify(conn, r["firm_id"], "reminder", r["note"], r["party_name"] or "", tone="brand", tag="Reminder", href=href, action="Open", user_id=r["user_id"], dedupe_key=f"rem:{r['id']}")
        await db.run(conn, "UPDATE reminders SET status = 'done' WHERE id = %s", r["id"])
        user = await db.one(conn, "SELECT email FROM users WHERE id = %s", r["user_id"]) if r["user_id"] else None
    if r["channel"] == "email" and user:
        subject, html = mail.reminder(r["firm_name"], r["note"], r["party_name"], f"{settings().app_url}{href}")
        await send_email({"job_id": "inline"}, to=user["email"], subject=subject, html=html, template="reminder", firm_id=r["firm_id"])
    await events.changed(r["firm_id"], "notification", "created")
    return "fired"


@recorded
async def cleanup(ctx, **_) -> str:
    async with db.tx() as conn:
        otp = await db.run(conn, "DELETE FROM otp_codes WHERE created_at < now() - interval '1 day'")
        ses = await db.run(conn, "DELETE FROM sessions WHERE expires_at < now() - interval '7 days' OR revoked_at < now() - interval '7 days'")
        runs = await db.run(conn, "DELETE FROM job_runs WHERE finished_at < now() - interval '30 days'")
        mails = await db.run(conn, "DELETE FROM email_log WHERE created_at < now() - interval '90 days'")
    return f"otp {otp}, sessions {ses}, runs {runs}, emails {mails}"


FUNCTIONS = [send_email, email_report, email_statement, daily_report, weekly_report, monthly_report, due_reminders, stock_check, fire_reminder, cleanup]
