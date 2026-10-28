"""Pure business maths — a faithful port of web/src/lib/calc.ts and reports.ts.

No I/O here. Inputs are plain dicts as they come out of Postgres (snake_case),
outputs are plain dicts in the web app's camelCase shapes. Keeping this pure
means the API, the voice agent and the background jobs all compute exactly the
same numbers, and the frontend and backend can be checked against each other.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Iterable

from ..core.dates import Span, add_days, days_between, day_start, iso_day
from ..core.money import D0, dec, js_round

# ================================================================== bills


def item_amount(item: dict) -> Decimal:
    return dec(item.get("qty")) * dec(item.get("rate"))


def charge_amount(charge: dict, subtotal: Decimal, qty: Decimal) -> Decimal:
    v = dec(charge.get("value"))
    kind = charge.get("kind")
    if kind == "percent":
        return subtotal * v / 100
    if kind == "perQtl":
        return qty * v
    return v


def compute_bill(items: list[dict], charges: list[dict]) -> dict:
    """Totals for a bill. Same rounding as billTotal() in the web app."""
    qty = sum((dec(i.get("qty")) for i in items), D0)
    subtotal = sum((item_amount(i) for i in items), D0)
    lines = []
    aadhat = D0
    for c in charges:
        raw = charge_amount(c, subtotal, qty)
        amount = js_round(raw) * int(c.get("sign", 1))
        lines.append({**c, "amount": amount})
        if str(c.get("label", "")).lower().startswith("aadhat"):
            aadhat = js_round(raw)
    total = js_round(subtotal + sum((l["amount"] for l in lines), D0))
    return {"qty": qty, "subtotal": subtotal, "charges": lines, "total": total, "aadhat": aadhat, "itemsSummary": items_summary(items)}


def items_summary(items: list[dict]) -> str:
    if not items:
        return "—"
    first = items[0]
    more = f" +{len(items) - 1}" if len(items) > 1 else ""
    return f"{first['commodity']} {_qty(first.get('qty'))} qtl{more}"


def _qty(v) -> str:
    d = round(dec(v), 2).normalize()
    return format(d, "f")


def default_charges(kind: str, settings: dict) -> list[dict]:
    """The charges a new bill starts with (same as the web form)."""
    if kind == "sale":
        return [
            {"label": "Aadhat", "kind": "percent", "value": dec(settings.get("aadhatPct", 2)), "sign": 1},
            {"label": "Mandi fee", "kind": "percent", "value": dec(settings.get("mandiFeePct", 1)), "sign": 1},
            {"label": "Palledari", "kind": "perQtl", "value": dec(settings.get("palledariPerQtl", 12)), "sign": 1},
        ]
    return [{"label": "Hamali", "kind": "perQtl", "value": dec(settings.get("hamaliPerQtl", 10)), "sign": -1}]


# ================================================================== party ledger


def _mode_label(mode: str | None) -> str:
    return {"udhaar": "Udhaar", "upi": "UPI", "cash": "Cash"}.get(mode or "", (mode or "").upper())


def party_ledger(party: dict, bills: Iterable[dict], payments: Iterable[dict]) -> list[dict]:
    """Entries in a party's khata. Positive balance = the party owes us (Dr)."""
    raw: list[dict] = []
    opening = dec(party.get("opening"))
    if opening:
        odate = party["opening_date"]
        raw.append(
            {
                "id": f"{party['id']}-open",
                "date": day_start(odate),
                "voucher": "—",
                "particulars": "Opening balance",
                "sub": party.get("opening_note"),
                "dr": opening if opening > 0 else D0,
                "cr": -opening if opening < 0 else D0,
                "due": party.get("opening_due") or add_days(odate, int(party.get("credit_days") or 0)),
                "ref": None,
            }
        )
    for b in bills:
        if b["party_id"] != party["id"] or b["status"] != "saved":
            continue
        total = dec(b["total"])
        label = f"{'Sale' if b['kind'] == 'sale' else 'Purchase'} · {b['items_summary']}"
        how = f"{_mode_label(b['mode'])} · {'by voice' if b['source'] == 'voice' else 'manual'}"
        due = b["due_date"] if b["mode"] == "udhaar" else None
        paid = dec(b.get("paid_now")) if b["mode"] == "udhaar" else total
        paid_mode = (b.get("paid_now_mode") if b["mode"] == "udhaar" else b["mode"]) or ""
        if b["kind"] == "sale":
            raw.append({"id": b["id"], "date": b["date"], "voucher": b["no"], "particulars": label, "sub": how, "dr": total, "cr": D0, "due": due, "ref": b["no"]})
            if paid:
                raw.append({"id": f"{b['id']}-paid", "date": b["date"], "voucher": b["no"], "particulars": f"Paid at counter · {paid_mode.upper()}", "sub": None, "dr": D0, "cr": paid, "due": None, "ref": b["no"]})
        else:
            raw.append({"id": b["id"], "date": b["date"], "voucher": b["no"], "particulars": label, "sub": how, "dr": D0, "cr": total, "due": due, "ref": b["no"]})
            if paid:
                raw.append({"id": f"{b['id']}-paid", "date": b["date"], "voucher": b["no"], "particulars": f"Paid · {paid_mode.upper()}", "sub": None, "dr": paid, "cr": D0, "due": None, "ref": b["no"]})
    for p in payments:
        if p.get("party_id") != party["id"] or p["kind"] == "expense":
            continue
        raw.append(
            {
                "id": p["id"],
                "date": p["date"],
                "voucher": p["no"],
                "particulars": f"{'Received' if p['direction'] == 'in' else 'Paid'} · {p['mode'].upper()}",
                "sub": p.get("particulars"),
                "dr": dec(p["amount"]) if p["direction"] == "out" else D0,
                "cr": dec(p["amount"]) if p["direction"] == "in" else D0,
                "due": None,
                "ref": None,
            }
        )
    raw.sort(key=lambda e: e["date"])  # stable: a bill stays before its counter payment
    bal = D0
    out = []
    for e in raw:
        bal += e["dr"] - e["cr"]
        out.append({**e, "balance": bal})
    return out


def summarize_party(party: dict, entries: list[dict], today: date) -> dict:
    """Balance, open dues (FIFO), overdue, ageing and credit-limit use — same as summarizeParty()."""
    balance = entries[-1]["balance"] if entries else D0
    side = "dr" if balance > Decimal("0.5") else "cr" if balance < Decimal("-0.5") else "nil"
    due_entries = [e for e in entries if e["due"] is not None]
    non_due = sum(((e["cr"] if side == "cr" else e["dr"]) for e in entries if e["due"] is None), D0)
    all_credits = sum(((e["dr"] if side == "cr" else e["cr"]) for e in entries), D0) - non_due
    credits = max(D0, all_credits)
    open_items: list[dict] = []
    if side != "nil":
        for d in due_entries:
            amt = d["dr"] if side == "dr" else d["cr"]
            if not amt:
                continue
            used = min(credits, amt)
            credits -= used
            if amt - used > Decimal("0.5"):
                open_items.append({"ref": "Opening" if d["voucher"] == "—" else d["voucher"], "date": iso_day(d["date"]), "due": iso_day(d["due"]), "amount": js_round(amt - used)})
    overdue_items = [o for o in open_items if days_between(o["due"], today) > 0]
    overdue = sum((o["amount"] for o in overdue_items), D0)
    overdue_days = max((days_between(o["due"], today) for o in overdue_items), default=0)
    upcoming = sorted((o for o in open_items if days_between(o["due"], today) <= 0), key=lambda o: o["due"])
    aging = {"b0": D0, "b16": D0, "b31": D0, "b60": D0}
    for o in open_items:
        age = days_between(o["date"], today)
        key = "b0" if age <= 15 else "b16" if age <= 30 else "b31" if age <= 60 else "b60"
        aging[key] += o["amount"]
    last = entries[-1] if entries else None
    limit = dec(party.get("credit_limit")) if party.get("credit_limit") is not None else None
    return {
        "partyId": party["id"],
        "balance": balance,
        "side": side,
        "open": open_items,
        "overdue": overdue,
        "overdueDays": overdue_days,
        "nextDue": upcoming[0] if upcoming else None,
        "aging": aging,
        "limitUsed": min(100, int(js_round(max(balance, D0) / limit * 100))) if limit else 0,
        "lastActivity": last["date"] if last else None,
        "lastRef": last["voucher"] if last and last["voucher"] != "—" else None,
    }


def due_status(summary: dict, today: date) -> dict:
    if summary["overdue"] > 0:
        return {"key": "over", "label": f"Overdue {summary['overdueDays']} d"}
    nd = summary.get("nextDue")
    if not nd:
        return {"key": "none", "label": "No dues"}
    d = days_between(today, nd["due"])
    if d <= 7:
        return {"key": "week", "label": "Due today" if d == 0 else f"Due in {d} d"}
    return {"key": "later", "label": f"Due in {d} d"}


def slice_ledger(entries: list[dict], span: Span | None) -> dict:
    """A ledger cut to a range: rows inside it, balance brought forward, closing balance."""
    before = [e for e in entries if span and iso_day(e["date"]) < span.start]
    rows = [e for e in entries if not span or span.contains(e["date"])]
    bf = before[-1]["balance"] if before else D0
    return {
        "rows": rows,
        "hasBf": bool(before),
        "broughtForward": bf,
        "closing": rows[-1]["balance"] if rows else bf,
        "dr": sum((e["dr"] for e in rows), D0),
        "cr": sum((e["cr"] for e in rows), D0),
    }


def draft_impact(total: Decimal, kind: str, mode: str, paid_now: Decimal | None, summary: dict, credit_limit: Decimal | None) -> dict:
    """What the party's balance looks like if this draft is saved."""
    add = total - dec(paid_now) if mode == "udhaar" else D0
    new_balance = summary["balance"] + (add if kind == "sale" else -add)
    return {
        "total": total,
        "previous": summary["balance"],
        "newBalance": new_balance,
        "limitUsedAfter": min(100, int(js_round(max(new_balance, D0) / credit_limit * 100))) if credit_limit else 0,
        "limitLeft": max(D0, credit_limit - max(new_balance, D0)) if credit_limit else None,
        "overLimit": bool(credit_limit and new_balance > credit_limit),
    }


# ================================================================== cash / UPI / udhaar books


def book_movements(mode: str, bills: Iterable[dict], payments: Iterable[dict]) -> list[tuple[datetime, Decimal]]:
    out = []
    for b in bills:
        if b["status"] != "saved":
            continue
        amt = D0
        if b["mode"] == mode:
            amt = dec(b["total"])
        elif b["mode"] == "udhaar" and b.get("paid_now") and b.get("paid_now_mode") == mode:
            amt = dec(b["paid_now"])
        if amt:
            out.append((b["date"], amt if b["kind"] == "sale" else -amt))
    for p in payments:
        if p["mode"] == mode:
            out.append((p["date"], dec(p["amount"]) if p["direction"] == "in" else -dec(p["amount"])))
    return out


def opening_on(mode: str, firm: dict, bills: list[dict], payments: list[dict], day: date) -> Decimal:
    """Cash/UPI balance at the start of `day`, derived from the firm's known opening."""
    base = dec(firm["cash_opening" if mode == "cash" else "upi_opening"])
    d0: date = firm["opening_date"]
    moves = book_movements(mode, bills, payments)
    if day >= d0:
        return base + sum((amt for at, amt in moves if d0 <= iso_day(at) < day), D0)
    return base - sum((amt for at, amt in moves if day <= iso_day(at) < d0), D0)


def account_book(mode: str, opening: Decimal, bills: Iterable[dict], payments: Iterable[dict], names: dict[str, str], span: Span) -> dict:
    raw = []
    for b in bills:
        if b["status"] != "saved" or not span.contains(b["date"]):
            continue
        amt = D0
        if b["mode"] == mode:
            amt = dec(b["total"])
        elif b["mode"] == "udhaar" and b.get("paid_now") and b.get("paid_now_mode") == mode:
            amt = dec(b["paid_now"])
        if not amt:
            continue
        raw.append(
            {
                "id": b["id"],
                "at": b["date"],
                "voucher": b["no"],
                "particulars": f"{'Sale' if b['kind'] == 'sale' else 'Purchase'} · {names.get(b['party_id'], '')}",
                "sub": f"{b['items_summary']} · {'voice' if b['source'] == 'voice' else 'manual'}{(' · ref ••' + b['upi_ref']) if b.get('upi_ref') else ''}",
                "inAmt": amt if b["kind"] == "sale" else D0,
                "outAmt": amt if b["kind"] == "purchase" else D0,
                "href": f"/bills/{b['no']}",
            }
        )
    for p in payments:
        if p["mode"] != mode or not span.contains(p["date"]):
            continue
        raw.append(
            {
                "id": p["id"],
                "at": p["date"],
                "voucher": p["no"],
                "particulars": p["particulars"],
                "sub": names.get(p.get("party_id") or "", ""),
                "inAmt": dec(p["amount"]) if p["direction"] == "in" else D0,
                "outAmt": dec(p["amount"]) if p["direction"] == "out" else D0,
                "href": None,
            }
        )
    raw.sort(key=lambda r: r["at"])
    bal = opening
    rows = []
    for r in raw:
        bal += r["inAmt"] - r["outAmt"]
        rows.append({**r, "day": iso_day(r["at"]), "time": r["at"].astimezone(_ist()).strftime("%H:%M"), "balance": bal})
    total_in = sum((r["inAmt"] for r in rows), D0)
    total_out = sum((r["outAmt"] for r in rows), D0)
    return {"account": mode, "from": span.start, "to": span.end, "opening": opening, "rows": rows, "totalIn": total_in, "totalOut": total_out, "closing": opening + total_in - total_out}


def udhaar_book(bills: Iterable[dict], names: dict[str, str], span: Span, net_now: Decimal) -> dict:
    rows = []
    for b in sorted((b for b in bills if b["status"] == "saved" and b["mode"] == "udhaar" and span.contains(b["date"])), key=lambda b: b["date"]):
        amt = dec(b["total"]) - dec(b.get("paid_now"))
        rows.append(
            {
                "id": b["id"],
                "day": iso_day(b["date"]),
                "time": b["date"].astimezone(_ist()).strftime("%H:%M"),
                "voucher": b["no"],
                "particulars": names.get(b["party_id"], ""),
                "sub": f"{b['items_summary']} · {'voice' if b['source'] == 'voice' else 'manual'}",
                "given": amt if b["kind"] == "sale" else D0,
                "taken": amt if b["kind"] == "purchase" else D0,
                "due": b.get("due_date"),
                "href": f"/bills/{b['no']}",
            }
        )
    return {
        "account": "udhaar",
        "from": span.start,
        "to": span.end,
        "rows": rows,
        "totalIn": sum((r["given"] for r in rows), D0),
        "totalOut": sum((r["taken"] for r in rows), D0),
        "closing": net_now,
    }


def _ist():
    from ..core.dates import IST

    return IST


# ================================================================== day stats & reports


def day_stats(bills: Iterable[dict], payments: Iterable[dict], span: Span) -> dict:
    inside = [b for b in bills if b["status"] == "saved" and span.contains(b["date"])]
    sales = [b for b in inside if b["kind"] == "sale"]
    purchases = [b for b in inside if b["kind"] == "purchase"]
    tot = lambda xs: sum((dec(b["total"]) for b in xs), D0)  # noqa: E731
    by = lambda m: [b for b in sales if b["mode"] == m]  # noqa: E731
    sales_total, purchase_total = tot(sales), tot(purchases)
    return {
        "salesTotal": sales_total,
        "salesCount": len(sales),
        "purchaseTotal": purchase_total,
        "purchaseCount": len(purchases),
        "purchaseQty": sum((dec(b["qty"]) for b in purchases), D0),
        "salesQty": sum((dec(b["qty"]) for b in sales), D0),
        "margin": sales_total - purchase_total,
        "aadhat": sum((dec(b["aadhat"]) for b in sales), D0),
        "cash": tot(by("cash")),
        "upi": tot(by("upi")),
        "udhaar": tot(by("udhaar")),
        "cashCount": len(by("cash")),
        "upiCount": len(by("upi")),
        "udhaarCount": len(by("udhaar")),
        "voiceCount": sum(1 for b in inside if b["source"] == "voice"),
        "manualCount": sum(1 for b in inside if b["source"] == "manual"),
        "kisans": len({b["party_id"] for b in purchases}),
        "receipts": sum((dec(p["amount"]) for p in payments if span.contains(p["date"]) and p["direction"] == "in"), D0),
    }


def trade_report(kind: str, bills: list[dict], items_by_bill: dict[str, list[dict]], payments: list[dict], names: dict[str, str], span: Span) -> dict:
    """Sales or purchase report for a range (same as web/src/lib/reports.ts)."""
    stats = day_stats(bills, payments, span)
    chosen = sorted((b for b in bills if b["kind"] == kind and b["status"] == "saved" and span.contains(b["date"])), key=lambda b: b["date"])
    sale = kind == "sale"
    by_com: dict[str, dict] = {}
    for b in chosen:
        total, q = dec(b["total"]), dec(b["qty"]) or Decimal(1)
        for it in items_by_bill.get(b["id"], []):
            c = by_com.setdefault(it["commodity"], {"qty": D0, "amount": D0})
            c["qty"] += dec(it["qty"])
            c["amount"] += total * dec(it["qty"]) / q
    by_party: dict[str, dict] = {}
    for b in chosen:
        p = by_party.setdefault(b["party_id"], {"count": 0, "qty": D0, "amount": D0})
        p["count"] += 1
        p["qty"] += dec(b["qty"])
        p["amount"] += dec(b["total"])
    mode_total = lambda m: sum((dec(b["total"]) for b in chosen if b["mode"] == m), D0)  # noqa: E731
    return {
        "kind": kind,
        "from": span.start,
        "to": span.end,
        "days": span.days,
        "total": stats["salesTotal" if sale else "purchaseTotal"],
        "count": stats["salesCount" if sale else "purchaseCount"],
        "qty": stats["salesQty" if sale else "purchaseQty"],
        "otherTotal": stats["purchaseTotal" if sale else "salesTotal"],
        "otherCount": stats["purchaseCount" if sale else "salesCount"],
        "margin": stats["margin"],
        "aadhat": stats["aadhat"],
        "cash": mode_total("cash"),
        "upi": mode_total("upi"),
        "udhaar": mode_total("udhaar"),
        "byCommodity": sorted(({"commodity": k, "qty": v["qty"], "amount": js_round(v["amount"])} for k, v in by_com.items()), key=lambda r: -r["amount"]),
        "byParty": sorted(({"party": names.get(k, ""), **v} for k, v in by_party.items()), key=lambda r: -r["amount"]),
        "bills": [
            {
                "no": b["no"],
                "day": iso_day(b["date"]),
                "time": b["date"].astimezone(_ist()).strftime("%H:%M"),
                "party": names.get(b["party_id"], ""),
                "items": b["items_summary"],
                "mode": "Udhaar" if b["mode"] == "udhaar" else b["mode"].upper(),
                "amount": dec(b["total"]),
            }
            for b in chosen
        ],
        "drafts": sum(1 for b in bills if b["kind"] == kind and b["status"] == "draft" and span.contains(b["date"])),
    }


def series(bills: Iterable[dict], today: date, days: int) -> list[dict]:
    """Daily sales / purchase / account split for the dashboard chart."""
    start = today - timedelta(days=days - 1)
    buckets = {start + timedelta(days=i): {"sales": D0, "purchase": D0, "cash": D0, "upi": D0, "udhaar": D0} for i in range(days)}
    for b in bills:
        if b["status"] != "saved":
            continue
        d = iso_day(b["date"])
        if d not in buckets:
            continue
        t = dec(b["total"])
        if b["kind"] == "sale":
            buckets[d]["sales"] += t
            buckets[d][b["mode"]] += t
        else:
            buckets[d]["purchase"] += t
    return [{"day": d, "label": d.strftime("%a %d"), **v} for d, v in buckets.items()]
