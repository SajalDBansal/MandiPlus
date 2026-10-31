"""`python -m mandikhata.seed [--reset]` — load the web app's demo data (seed/demo.json) as firm f_demo.

Log in as DEMO_OWNER_EMAIL (or DEMO_OWNER_PHONE). Set DEMO_TODAY=2026-11-21 so
"today" matches the demo data.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import sys
from datetime import date

from .core import db, log
from .core.config import ROOT, settings
from .core.dates import parse_ts
from .core.jsonx import dumps
from .domain import calc
from .domain.match import COMMODITY_WORDS
from .services import firms

FIRM_ID = "f_demo"
logger = logging.getLogger("seed")


def _digits(v: str | None) -> str | None:
    d = re.sub(r"\D", "", v or "")
    return d[-10:] if len(d) >= 10 else None


def _n(no: str) -> int:
    m = re.search(r"(\d+)$", no or "")
    return int(m.group(1)) if m else 0


async def seed(reset: bool = False) -> bool:
    data = json.loads((ROOT / "seed" / "demo.json").read_text(encoding="utf-8"))
    s = settings()
    async with db.tx() as conn:
        if await db.one(conn, "SELECT 1 FROM firms WHERE id = %s", FIRM_ID):
            if not reset:
                logger.info("demo firm already exists (use --reset to reload)")
                return False
            await db.run(conn, "DELETE FROM firms WHERE id = %s", FIRM_ID)
        f = data["firm"]
        today = date.fromisoformat(data["meta"]["today"])
        settings_json = firms.merged_settings(data.get("settings", {}))
        # The demo has no bill history before Nov 2026: keep its chart history so the dashboard looks lived-in.
        settings_json["demoSeries"] = data["series"]
        await db.run(
            conn,
            """INSERT INTO firms (id, name, short_name, business, mandi, address, phone, licence_no, upi_id, financial_year,
                                  cash_opening, upi_opening, opening_date, settings)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)""",
            FIRM_ID, f["name"], f["shortName"], f["business"], f["mandi"], f["address"], f["phone"], f["licenceNo"], f["upiId"],
            f["financialYear"], f["cashOpening"], f["upiOpening"], today, dumps(settings_json).decode(),
        )
        for i, u in enumerate(data["users"]):
            owner = u["role"] == "owner"
            await db.run(
                conn,
                """INSERT INTO users (id, firm_id, name, email, phone, role, role_label, voice, email_verified_at, terms_accepted_at)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, now(), now())""",
                f"u_demo{i}", FIRM_ID, u["name"],
                s.demo_owner_email if owner else u["email"],
                s.demo_owner_phone if owner else f"98120000{i:02d}",
                u["role"], u.get("roleLabel", "").split(" · ")[0], u.get("voice", True),
            )
        for p in data["parties"]:
            await db.run(
                conn,
                """INSERT INTO parties (id, firm_id, code, name, alias, type, phone, whatsapp, city, address, gstin, upi_id,
                                        credit_limit, credit_days, opening, opening_date, opening_due, opening_note, since)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                p["id"], FIRM_ID, p["code"], p["name"], p.get("alias") or p["name"], p["type"], _digits(p.get("phone")), _digits(p.get("whatsapp")),
                p.get("city", ""), p.get("address"), p.get("gstin"), p.get("upiId"), p.get("creditLimit"), p.get("creditDays", 15),
                p.get("opening", 0), p.get("openingDate") or today, p.get("openingDue"), p.get("openingNote"), p.get("since") or today,
            )
        for st in data["stock"]:
            await db.run(
                conn,
                """INSERT INTO stock_items (id, firm_id, commodity, hindi, variety, aliases, stock_qty, avg_cost, rate, rate_change, days_in_godown, avg_daily_sale)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                st["id"], FIRM_ID, st["commodity"], st.get("hindi", ""), st.get("variety", ""), COMMODITY_WORDS.get(st["commodity"], []),
                st["stockQty"], st["avgCost"], st["rate"], st.get("rateChange", 0), st.get("daysInGodown", 0), st.get("avgDailySale", 0),
            )
        counters = {"bill:sale": 0, "bill:purchase": 0, "pay:receipt": 0, "pay:payment": 0, "pay:expense": 0, "party": len(data["parties"])}
        for b in data["bills"]:
            totals = calc.compute_bill(b["items"], b["charges"])
            await db.run(
                conn,
                """INSERT INTO bills (id, firm_id, no, kind, party_id, date, mode, status, source, due_date, paid_now, paid_now_mode, upi_ref,
                                      vehicle_no, notes, subtotal, qty, total, aadhat, items_summary, created_by, edited_at)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                b["id"], FIRM_ID, b["no"], b["kind"], b["partyId"], parse_ts(b["date"]), b["mode"], b["status"], b.get("source", "manual"),
                b.get("dueDate"), b.get("paidNow"), b.get("paidNowMode"), b.get("upiRef"), b.get("vehicleNo"), b.get("notes"),
                totals["subtotal"], totals["qty"], totals["total"], totals["aadhat"], totals["itemsSummary"], b.get("createdBy", ""),
                parse_ts(b["editedAt"]) if b.get("editedAt") else None,
            )
            for pos, it in enumerate(b["items"]):
                await db.run(conn, "INSERT INTO bill_items (id, bill_id, pos, commodity, variety, bags, qty, rate, amount) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)",
                             f"{b['id']}-i{pos}", b["id"], pos, it["commodity"], it.get("variety", ""), it.get("bags", 0), it["qty"], it["rate"], calc.item_amount(it))
            for pos, c in enumerate(totals["charges"]):
                await db.run(conn, "INSERT INTO bill_charges (id, bill_id, pos, label, kind, value, sign, amount) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
                             f"{b['id']}-c{pos}", b["id"], pos, c["label"], c["kind"], c["value"], c["sign"], c["amount"])
            for h in b.get("history") or []:
                await db.run(conn, "INSERT INTO bill_history (bill_id, at, field, from_value, to_value) VALUES (%s, %s, %s, %s, %s)", b["id"], parse_ts(h["at"]), h["field"], h["from"], h["to"])
            key = f"bill:{b['kind']}"
            counters[key] = max(counters[key], _n(b["no"]))
        for p in data["payments"]:
            await db.run(
                conn,
                """INSERT INTO payments (id, firm_id, no, party_id, date, amount, mode, direction, kind, particulars, against, source)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                p["id"], FIRM_ID, p["no"], p.get("partyId"), parse_ts(p["date"]), p["amount"], p["mode"], p["direction"], p["kind"],
                p.get("particulars", ""), p.get("against"), p.get("source", "manual"),
            )
            key = f"pay:{p['kind']}"
            counters[key] = max(counters[key], _n(p["no"]))
        for t in data["trips"]:
            await db.run(
                conn,
                """INSERT INTO trips (id, firm_id, vehicle_no, status, from_place, to_place, departure, eta, progress, load, qty, bill_no,
                                      driver, driver_phone, freight, freight_paid, transporter_id, note)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                t["id"], FIRM_ID, t["vehicleNo"], t["status"], t["from"], t["to"], parse_ts(t["departure"]) if t.get("departure") else None,
                parse_ts(t["eta"]) if t.get("eta") else None, t.get("progress", 0), t.get("load", ""), t.get("qty", 0), t.get("billNo"),
                t.get("driver", ""), t.get("driverPhone", ""), t.get("freight", 0), t.get("freightPaid", "unpaid"), t.get("transporterId"), t.get("note"),
            )
        seq = 0
        for a in sorted(data["activity"], key=lambda a: a["seq"]):
            seq = max(seq, a["seq"])
            await db.run(
                conn,
                "INSERT INTO activity (firm_id, seq, at, source, kind, who, title, detail, quote, status, href) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                FIRM_ID, a["seq"], parse_ts(a["at"]), a["source"], a["kind"], a["who"], a["title"], a["detail"], a.get("quote"), a["status"], a.get("href"),
            )
        counters["activity"] = seq
        for n in data["notifications"]:
            await db.run(
                conn,
                """INSERT INTO notifications (id, firm_id, kind, tone, tag, title, detail, href, action, read_at, created_at)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                n["id"], FIRM_ID, n["kind"], n["tone"], n["tag"], n["title"], n["detail"], n["href"], n["action"],
                parse_ts(n["at"]) if n.get("read") else None, parse_ts(n["at"]),
            )
        for key, value in counters.items():
            if value:
                await db.run(conn, "INSERT INTO firm_counters (firm_id, key, value) VALUES (%s, %s, %s)", FIRM_ID, key, value)
        await firms.sync_schedules(conn, FIRM_ID, settings_json)
        await firms.ensure_system_schedules(conn)
    from .core import events

    await events.changed(FIRM_ID, "firm", "seeded")
    logger.info("demo firm loaded: %d parties, %d bills, %d payments. Log in as %s", len(data["parties"]), len(data["bills"]), len(data["payments"]), s.demo_owner_email)
    return True


async def main() -> None:
    log.setup("seed", json_logs=False)
    await db.migrate()
    await db.open_pool(max_size=2)
    try:
        await seed(reset="--reset" in sys.argv)
    finally:
        await db.close_pool()
        from .core import redis

        await redis.close()


if __name__ == "__main__":
    asyncio.run(main())
