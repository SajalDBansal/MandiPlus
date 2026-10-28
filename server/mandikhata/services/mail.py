"""Email through Resend (https://resend.com), plus the HTML templates.

* With no RESEND_API_KEY the email is only logged (development).
* Every attempt is written to email_log. Non-critical mail stops at EMAIL_DAILY_CAP
  so the free tier (100/day) is never exceeded; OTP mail is always sent.
* Resend can only deliver to any address once a sending domain is verified.
  Until then it delivers only to the Resend account's own email.
"""

from __future__ import annotations

import html
import logging
from datetime import date

import httpx

from ..core import db
from ..core.config import settings
from ..core.money import inr, num

log = logging.getLogger("mail")
RESEND_URL = "https://api.resend.com/emails"
BRAND = "#cc4410"


class EmailCapReached(Exception):
    pass


class EmailRejected(Exception):
    """Resend refused the email (bad key, unverified domain, bad address). Retrying won't help."""


async def sent_today(conn: db.Conn) -> int:
    return await db.val(conn, "SELECT count(*) FROM email_log WHERE created_at >= date_trunc('day', now()) AND status = 'sent'")


async def send(to: str, subject: str, body_html: str, *, template: str, firm_id: str | None = None, critical: bool = False, text: str | None = None) -> str:
    """Send one email. Returns the status written to email_log."""
    s = settings()
    async with db.tx() as conn:
        if not critical and s.resend_api_key and await sent_today(conn) >= s.email_daily_cap:
            await _log(conn, firm_id, to, subject, template, "capped", error="daily cap reached")
            raise EmailCapReached(f"Daily email cap ({s.email_daily_cap}) reached")
    status, provider_id, error, permanent = "logged", None, None, False
    if s.resend_api_key:
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                res = await client.post(
                    RESEND_URL,
                    headers={"Authorization": f"Bearer {s.resend_api_key}"},
                    json={"from": s.email_from, "to": [to], "subject": subject, "html": body_html, **({"text": text} if text else {})},
                )
            if res.status_code >= 300:
                status, error = "failed", f"{res.status_code} {res.text[:300]}"
                permanent = 400 <= res.status_code < 500 and res.status_code != 429
            else:
                status, provider_id = "sent", res.json().get("id")
        except httpx.HTTPError as e:
            status, error = "failed", str(e)[:300]
    else:
        log.info("EMAIL (not sent, no RESEND_API_KEY) to=%s subject=%s", to, subject)
    async with db.tx() as conn:
        await _log(conn, firm_id, to, subject, template, status, provider_id, error)
    if status == "failed":
        if permanent:
            raise EmailRejected(error)
        raise RuntimeError(f"email failed: {error}")  # network / 5xx / 429: worth retrying
    return status


async def _log(conn, firm_id, to, subject, template, status, provider_id=None, error=None) -> None:
    await db.run(
        conn,
        "INSERT INTO email_log (firm_id, to_email, subject, template, status, provider_id, error) VALUES (%s, %s, %s, %s, %s, %s, %s)",
        firm_id,
        to,
        subject,
        template,
        status,
        provider_id,
        error,
    )


# ================================================================== templates

e = html.escape


def layout(title: str, body: str, cta: tuple[str, str] | None = None, footer: str = "") -> str:
    button = (
        f'<p style="margin:24px 0"><a href="{e(cta[1])}" style="background:{BRAND};color:#fff;text-decoration:none;'
        f'padding:12px 20px;border-radius:999px;font-weight:600;display:inline-block">{e(cta[0])}</a></p>'
        if cta
        else ""
    )
    return f"""<!doctype html><html><body style="margin:0;background:#f4f4f3;font-family:Inter,Segoe UI,Arial,sans-serif;color:#151515">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:20px;padding:28px">
<tr><td>
<div style="display:inline-block;background:{BRAND};color:#fff;font-weight:800;border-radius:10px;padding:6px 10px">M</div>
<span style="font-weight:700;margin-left:8px">MandiKhata</span>
<h1 style="font-size:20px;margin:20px 0 8px">{e(title)}</h1>
{body}{button}
<p style="color:#8a8a8a;font-size:12px;margin-top:28px">{footer or "You get this email because you use MandiKhata."}</p>
</td></tr></table></td></tr></table></body></html>"""


def otp(code: str, purpose: str, name: str | None = None) -> tuple[str, str, str]:
    subject = f"{code} is your MandiKhata code"
    hello = f"Namaste {e(name)}," if name else "Namaste,"
    what = "finish creating your account" if purpose == "signup" else "log in"
    body = f"""<p>{hello}</p><p>Use this code to {what}. It works for 10 minutes.</p>
<p style="font-size:32px;font-weight:800;letter-spacing:8px;margin:16px 0">{e(code)}</p>
<p style="color:#646464">If you didn't ask for this, you can ignore this email.</p>"""
    return subject, layout("Your one-time code", body, footer="Never share this code with anyone, even if they say they are from MandiKhata."), f"Your MandiKhata code is {code}. It works for 10 minutes."


def invite(name: str, firm: str, inviter: str, app_url: str) -> tuple[str, str]:
    body = f"<p>Namaste {e(name)},</p><p>{e(inviter)} added you to <b>{e(firm)}</b> on MandiKhata. Log in with this email address — we'll send you a one-time code.</p>"
    return f"You've been added to {firm} on MandiKhata", layout("You're invited", body, ("Log in", f"{app_url}/login"))


def _table(headers: list[str], rows: list[list[str]], right: set[int] = frozenset()) -> str:
    th = "".join(f'<th style="text-align:{"right" if i in right else "left"};padding:8px;background:#f4f4f3;font-size:12px">{e(h)}</th>' for i, h in enumerate(headers))
    trs = "".join(
        "<tr>" + "".join(f'<td style="text-align:{"right" if i in right else "left"};padding:8px;border-bottom:1px solid #eee;font-size:13px">{e(str(c))}</td>' for i, c in enumerate(r)) + "</tr>"
        for r in rows
    )
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:12px 0">{th and "<tr>" + th + "</tr>"}{trs}</table>'


def _stats(pairs: list[tuple[str, str]]) -> str:
    cells = "".join(f'<td style="background:#f4f4f3;border-radius:12px;padding:10px"><div style="color:#646464;font-size:12px">{e(l)}</div><div style="font-weight:700;font-size:16px">{e(v)}</div></td>' for l, v in pairs)
    return f'<table role="presentation" width="100%" cellspacing="6"><tr>{cells}</tr></table>'


def _period(a: date, b: date) -> str:
    return a.strftime("%d %b %Y") if a == b else f"{a.strftime('%d %b')} – {b.strftime('%d %b %Y')}"


def trade_report(firm: str, r: dict, app_url: str, link_query: str) -> tuple[str, str]:
    sale = r["kind"] == "sale"
    period = _period(r["from"], r["to"])
    name = "Sales report" if sale else "Purchase report"
    stats = (
        [("Sales", inr(r["total"])), ("Bills", str(r["count"])), ("Purchase", inr(r["otherTotal"])), ("Margin", inr(r["margin"]))]
        if sale
        else [("Purchase", inr(r["total"])), ("Entries", str(r["count"])), ("Quantity", f"{num(r['qty'])} qtl"), ("Sales", inr(r["otherTotal"]))]
    )
    body = (
        f"<p style='color:#646464'>{e(firm)} · {e(period)}</p>"
        + _stats(stats)
        + f"<p style='font-size:13px'>Cash {inr(r['cash'])} · UPI {inr(r['upi'])} · Udhaar {inr(r['udhaar'])}</p>"
        + "<h3 style='font-size:15px;margin-top:20px'>Commodity-wise</h3>"
        + _table(["Commodity", "Qty", "Amount"], [[c["commodity"], f"{num(c['qty'])} qtl", inr(c["amount"])] for c in r["byCommodity"]], {1, 2})
        + f"<h3 style='font-size:15px'>{'Top buyers' if sale else 'Kisan / seller-wise'}</h3>"
        + _table(["Party", "Bills", "Amount"], [[p["party"], str(p["count"]), inr(p["amount"])] for p in r["byParty"][:10]], {1, 2})
    )
    if not r["count"]:
        body += f"<p>No {'sale bills' if sale else 'purchase entries'} in this period.</p>"
    slug = "sales" if sale else "purchase"
    return f"{name} · {period} · {firm}", layout(f"{name} · {period}", body, ("Open the PDF", f"{app_url}/documents/report/{slug}?{link_query}"))


def statement(firm: str, party: str, summary: dict, cut: dict, period: str, app_url: str, party_id: str, link_query: str) -> tuple[str, str]:
    rows = [[r["date"].strftime("%d %b"), r["voucher"], r["particulars"], inr(r["dr"]) if r["dr"] else "", inr(r["cr"]) if r["cr"] else "", inr(abs(r["balance"]))] for r in cut["rows"]]
    body = (
        f"<p style='color:#646464'>{e(firm)} · {e(party)} · {e(period)}</p>"
        + _stats([("Closing balance", inr(abs(cut["closing"]))), ("Overdue now", inr(summary["overdue"]))])
        + _table(["Date", "Voucher", "Particulars", "Dr", "Cr", "Balance"], rows, {3, 4, 5})
    )
    q = f"?{link_query}" if link_query else ""
    return f"Statement · {party} · {firm}", layout(f"Khata statement · {party}", body, ("Open the PDF", f"{app_url}/documents/statement/{party_id}{q}"))


def due_digest(firm: str, overdue: list[dict], today_due: list[dict], app_url: str) -> tuple[str, str]:
    rows = [[d["name"], d["label"], inr(d["amount"])] for d in overdue + today_due]
    total = sum((d["amount"] for d in overdue), 0)
    body = (
        f"<p>{len(overdue)} parties are overdue ({inr(total)}), {len(today_due)} are due today.</p>"
        + _table(["Party", "Status", "Amount"], rows, {2})
        + "<p style='color:#646464'>Open Debtors to send each party a WhatsApp reminder in one tap.</p>"
    )
    return f"Payments due · {firm}", layout("Payments to collect", body, ("Open debtors", f"{app_url}/debtors"))


def low_stock(firm: str, items: list[dict], app_url: str) -> tuple[str, str]:
    body = "<p>These items will run out within a week at the current sale rate:</p>" + _table(
        ["Commodity", "In stock", "Days left"], [[i["commodity"], f"{num(i['stock_qty'])} qtl", str(i["days_left"])] for i in items], {1, 2}
    )
    return f"Low stock · {firm}", layout("Low stock", body, ("Open stock", f"{app_url}/stock"))


def reminder(firm: str, note: str, party: str | None, link: str | None) -> tuple[str, str]:
    body = f"<p style='font-size:16px'>{e(note)}</p>" + (f"<p style='color:#646464'>Party: {e(party)}</p>" if party else "")
    return f"Reminder · {note[:60]}", layout("Reminder", body, ("Open", link) if link else None)
