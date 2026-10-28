"""Shared bits: who is acting (Ctx), per-firm counters, the activity log, notifications."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..core import db, ids
from ..core.dates import now


@dataclass(frozen=True)
class Ctx:
    """Who is doing this, for which firm, and through which channel."""

    firm_id: str
    user_id: str | None = None
    who: str = ""
    role: str = "owner"
    source: str = "manual"  # manual | voice | auto
    quote: str | None = None  # the spoken sentence, for the activity log
    extra: dict = field(default_factory=dict)

    @property
    def is_owner(self) -> bool:
        return self.role == "owner"

    def voice(self, quote: str | None = None) -> "Ctx":
        return Ctx(self.firm_id, self.user_id, f"{self.who} via Munim" if "Munim" not in self.who else self.who, self.role, "voice", quote, self.extra)


# Numbering: prefix, first number, zero padding. Bill numbers are per firm and never reused.
COUNTERS = {
    "bill:sale": ("MB-", 1001, 4),
    "bill:purchase": ("PB-", 301, 3),
    "pay:receipt": ("RC-", 1, 4),
    "pay:payment": ("PY-", 1, 4),
    "pay:expense": ("EX-", 1, 3),
    "party": ("P-", 1, 3),
    "activity": ("", 1, 0),
}


async def next_number(conn: db.Conn, firm_id: str, key: str) -> tuple[int, str]:
    """Atomically take the next number (row lock on the counter, so no duplicates)."""
    prefix, start, pad = COUNTERS[key]
    value = await db.val(
        conn,
        """INSERT INTO firm_counters (firm_id, key, value) VALUES (%s, %s, %s)
           ON CONFLICT (firm_id, key) DO UPDATE SET value = firm_counters.value + 1
           RETURNING value""",
        firm_id,
        key,
        start,
    )
    return value, f"{prefix}{str(value).zfill(pad)}" if pad else str(value)


async def log_activity(conn: db.Conn, ctx: Ctx, kind: str, title: str, detail: str = "", *, status: str = "done", href: str | None = None, source: str | None = None) -> None:
    seq, _ = await next_number(conn, ctx.firm_id, "activity")
    await db.run(
        conn,
        """INSERT INTO activity (firm_id, seq, at, source, kind, who, title, detail, quote, status, href)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
        ctx.firm_id,
        seq,
        now(),
        source or ctx.source,
        kind,
        ctx.who,
        title,
        detail,
        ctx.quote,
        status,
        href,
    )


async def notify(
    conn: db.Conn,
    firm_id: str,
    kind: str,
    title: str,
    detail: str = "",
    *,
    tone: str = "neutral",
    tag: str = "",
    href: str = "",
    action: str = "",
    user_id: str | None = None,
    dedupe_key: str | None = None,
) -> bool:
    """In-app notification. With a dedupe_key, the same alert is only created once."""
    n = await db.run(
        conn,
        """INSERT INTO notifications (id, firm_id, user_id, kind, tone, tag, title, detail, href, action, dedupe_key)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
           ON CONFLICT (firm_id, dedupe_key) DO NOTHING""",
        ids.new("n"),
        firm_id,
        user_id,
        kind,
        tone,
        tag,
        title,
        detail,
        href,
        action,
        dedupe_key,
    )
    return n > 0


def camel(row: dict, mapping: dict[str, str] | None = None, drop: tuple[str, ...] = ("firm_id",)) -> dict:
    """snake_case DB row -> camelCase API dict."""
    out = {}
    for k, v in row.items():
        if k in drop:
            continue
        key = (mapping or {}).get(k) or _camel(k)
        out[key] = v
    return out


def _camel(s: str) -> str:
    head, *rest = s.split("_")
    return head + "".join(w[:1].upper() + w[1:] for w in rest)


_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{2,40}$")


async def client_id(conn: db.Conn, table: str, proposed: str | None, prefix: str) -> str:
    """Use the id the client already shows (optimistic UI) when it is well-formed and unused."""
    if proposed and _ID.match(proposed) and not await db.one(conn, f"SELECT 1 FROM {table} WHERE id = %s", proposed):
        return proposed
    return ids.new(prefix)


async def take_number(conn: db.Conn, firm_id: str, key: str, proposed: str | None, table: str, column: str = "no") -> str:
    """The client's proposed number (e.g. MB-1043) if it fits the series and is free; otherwise the next one.
    The counter always moves past a used number, so numbers are never reused."""
    prefix, _, _ = COUNTERS[key]
    # Two users saving at once would both see the same number as free: one at a time per series.
    await db.run(conn, "SELECT pg_advisory_xact_lock(hashtext(%s))", f"{firm_id}:{key}")
    m = re.fullmatch(re.escape(prefix) + r"(\d{1,9})", proposed or "")
    if m and not await db.one(conn, f"SELECT 1 FROM {table} WHERE firm_id = %s AND {column} = %s", firm_id, proposed):
        await db.run(
            conn,
            """INSERT INTO firm_counters (firm_id, key, value) VALUES (%s, %s, %s)
               ON CONFLICT (firm_id, key) DO UPDATE SET value = GREATEST(firm_counters.value, EXCLUDED.value)""",
            firm_id, key, int(m.group(1)),
        )
        return proposed
    while True:
        _, no = await next_number(conn, firm_id, key)
        if not await db.one(conn, f"SELECT 1 FROM {table} WHERE firm_id = %s AND {column} = %s", firm_id, no):
            return no
