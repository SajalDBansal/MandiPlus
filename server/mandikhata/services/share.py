"""Normal WhatsApp sharing (no Business API).

We build the message and a wa.me link; the person taps Send in WhatsApp. On a
phone the web app can also attach the PDF through the system share sheet.
Automatic sending is done by email instead (see the worker).
"""

from __future__ import annotations

from urllib.parse import quote

from ..core.config import settings
from ..core.dates import Span
from ..core.money import inr


def wa_link(phone: str | None, text: str) -> str:
    digits = "".join(ch for ch in (phone or "") if ch.isdigit())
    if len(digits) == 10:
        digits = "91" + digits
    base = f"https://wa.me/{digits}" if digits else "https://wa.me/"
    return f"{base}?text={quote(text)}"


def with_period(text: str, span: Span | None) -> str:
    if not span:
        return text
    head, _, rest = text.partition("\n")
    return f"{head}\nStatement period: {span.label()}.\n{rest}" if rest else f"{head}\nStatement period: {span.label()}."


def bill_message(bill: dict, party: dict, balance, firm_name: str) -> str:
    lines = [
        f"Namaste {party.get('alias') or party['name']} ji,",
        f"{'Bill' if bill['kind'] == 'sale' else 'Purchase entry'} {bill['no']}: {bill['itemsSummary']} — {inr(bill['total'])}.",
    ]
    if bill["mode"] == "udhaar":
        lines.append(f"Udhaar, due {bill['dueDate'].strftime('%d %b') if bill.get('dueDate') else 'soon'}.")
    if balance:
        lines.append(f"Kul baaki: {inr(abs(balance))}.")
    lines.append(f"PDF: {settings().app_url}/documents/bill/{bill['no']}")
    lines.append(f"— {firm_name}")
    return "\n".join(lines)


def statement_message(party: dict, summary: dict, firm_name: str, span: Span | None, reminder: bool = False) -> str:
    who = party.get("alias") or party["name"]
    if reminder and summary["overdue"] > 0:
        body = [f"Namaste {who} ji,", f"Aapka {inr(summary['overdue'])} ka payment {summary['overdueDays']} din se baaki hai (kul baaki {inr(abs(summary['balance']))}).", "Kripya jald bhugtan karein."]
    else:
        body = [f"Namaste {who} ji,", "Aapka khata statement attached hai.", f"Closing balance: {inr(abs(summary['balance']))}{f' ({inr(summary['overdue'])} overdue)' if summary['overdue'] else ''}."]
    q = f"?from={span.start}&to={span.end}" if span else ""
    text = "\n".join(body + [f"Statement: {settings().app_url}/documents/statement/{party['id']}{q}", f"— {firm_name}"])
    return with_period(text, span)


def report_message(r: dict, firm_name: str) -> str:
    sale = r["kind"] == "sale"
    period = Span(r["from"], r["to"]).label()
    return "\n".join(
        [
            f"{'Sales' if sale else 'Purchase'} report · {period}",
            f"Sales {inr(r['total'])} ({r['count']} bills) · Purchase {inr(r['otherTotal'])} · Margin {inr(r['margin'])}"
            if sale
            else f"Purchase {inr(r['total'])} ({r['count']} entries) · Sales {inr(r['otherTotal'])}",
            f"Cash {inr(r['cash'])} · UPI {inr(r['upi'])} · Udhaar {inr(r['udhaar'])}",
            f"— {firm_name}",
        ]
    )
