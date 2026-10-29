"""Godown stock and today's mandi rates. Saved bills move stock automatically."""

from __future__ import annotations

from decimal import Decimal

from ..core import db, events
from ..core.errors import Invalid
from ..core.money import D0, dec, inr
from .common import Ctx, camel, log_activity


def public(row: dict) -> dict:
    return camel(row, drop=("firm_id", "aliases", "updated_at"))


async def list_(firm_id: str) -> list[dict]:
    async with db.read() as conn:
        rows = await db.all(conn, "SELECT * FROM stock_items WHERE firm_id = %s ORDER BY commodity", firm_id)
    return [public(r) for r in rows]


async def known(conn: db.Conn, firm_id: str) -> list[dict]:
    return await db.all(conn, "SELECT commodity, hindi, variety, aliases, rate, stock_qty, avg_daily_sale FROM stock_items WHERE firm_id = %s", firm_id)


async def apply_bill(conn: db.Conn, firm_id: str, kind: str, items: list[dict], sign: int = 1) -> None:
    """sign=+1 when a bill is saved, -1 when it is cancelled/reversed.
    Sales take stock out; purchases bring it in (and update the average cost)."""
    for it in items:
        qty = dec(it["qty"]) * sign
        if kind == "sale":
            await db.run(conn, "UPDATE stock_items SET stock_qty = stock_qty - %s, updated_at = now() WHERE firm_id = %s AND lower(commodity) = lower(%s)", qty, firm_id, it["commodity"])
        else:
            row = await db.one(conn, "SELECT stock_qty, avg_cost FROM stock_items WHERE firm_id = %s AND lower(commodity) = lower(%s) FOR UPDATE", firm_id, it["commodity"])
            if not row:
                continue
            new_qty = row["stock_qty"] + qty
            cost = row["avg_cost"]
            if sign > 0 and new_qty > 0:
                cost = ((row["stock_qty"] * row["avg_cost"]) + qty * dec(it["rate"])) / new_qty
            await db.run(conn, "UPDATE stock_items SET stock_qty = %s, avg_cost = %s, updated_at = now() WHERE firm_id = %s AND lower(commodity) = lower(%s)", new_qty, round(cost, 2), firm_id, it["commodity"])


async def update_rates(ctx: Ctx, rates: dict[str, float]) -> list[dict]:
    if not rates:
        raise Invalid("No rates given")
    changed = []
    async with db.tx() as conn:
        for commodity, rate in rates.items():
            r = dec(rate)
            if r <= 0:
                raise Invalid(f"Rate for {commodity} must be more than 0")
            row = await db.one(conn, "SELECT rate FROM stock_items WHERE firm_id = %s AND lower(commodity) = lower(%s)", ctx.firm_id, commodity)
            if not row or row["rate"] == r:
                continue
            await db.run(
                conn,
                "UPDATE stock_items SET rate_change = %s - rate, rate = %s, updated_at = now() WHERE firm_id = %s AND lower(commodity) = lower(%s)",
                r,
                r,
                ctx.firm_id,
                commodity,
            )
            changed.append(f"{commodity} {inr(row['rate'])} → {inr(r)}")
        if changed:
            await log_activity(conn, ctx, "update", "Mandi rates updated", "; ".join(changed), href="/stock")
    if changed:
        await events.changed(ctx.firm_id, "stock", "updated")
    return await list_(ctx.firm_id)


def days_left(row: dict) -> Decimal:
    sale = dec(row.get("avg_daily_sale"))
    return (dec(row["stock_qty"]) / sale) if sale > 0 else Decimal(99)


async def low_stock(conn: db.Conn, firm_id: str, within_days: int = 7) -> list[dict]:
    rows = await db.all(conn, "SELECT * FROM stock_items WHERE firm_id = %s", firm_id)
    out = []
    for r in rows:
        dl = days_left(r)
        if dl < within_days:
            out.append({**r, "days_left": int(max(D0, dl))})
    return out
