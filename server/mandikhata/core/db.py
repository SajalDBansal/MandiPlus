"""Postgres access: one async connection pool per process, plain SQL, SQL-file migrations."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from .config import ROOT, settings

log = logging.getLogger("db")
MIGRATIONS = ROOT / "migrations"

_pool: AsyncConnectionPool | None = None

Conn = psycopg.AsyncConnection


async def open_pool(min_size: int | None = None, max_size: int | None = None) -> AsyncConnectionPool:
    global _pool
    if _pool is None:
        s = settings()
        _pool = AsyncConnectionPool(
            s.database_url,
            min_size=min_size or s.db_pool_min,
            max_size=max_size or s.db_pool_max,
            kwargs={"row_factory": dict_row, "autocommit": False},
            open=False,
            name="mandikhata",
        )
        await _pool.open(wait=True, timeout=30)
    return _pool


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None


def pool() -> AsyncConnectionPool:
    if _pool is None:
        raise RuntimeError("DB pool is not open")
    return _pool


@asynccontextmanager
async def tx() -> AsyncIterator[Conn]:
    """A connection inside one transaction: commits on success, rolls back on error."""
    async with pool().connection() as conn:
        async with conn.transaction():
            yield conn


@asynccontextmanager
async def read() -> AsyncIterator[Conn]:
    """A connection for reads (still a transaction, so multi-query reads are consistent)."""
    async with pool().connection() as conn:
        async with conn.transaction():
            yield conn


async def all(conn: Conn, sql: str, *params: Any) -> list[dict]:
    cur = await conn.execute(sql, params or None)
    return await cur.fetchall()


async def one(conn: Conn, sql: str, *params: Any) -> dict | None:
    cur = await conn.execute(sql, params or None)
    return await cur.fetchone()


async def val(conn: Conn, sql: str, *params: Any) -> Any:
    row = await one(conn, sql, *params)
    return None if row is None else next(iter(row.values()))


async def run(conn: Conn, sql: str, *params: Any) -> int:
    cur = await conn.execute(sql, params or None)
    return cur.rowcount


# ------------------------------------------------------------------ migrations
_LOCK = 72_431_001  # advisory lock id: only one process migrates at a time


async def migrate(url: str | None = None) -> list[str]:
    """Apply migrations/NNNN_*.sql that have not run yet. Safe to call from many processes."""
    applied: list[str] = []
    async with await psycopg.AsyncConnection.connect(url or settings().database_url, autocommit=True) as conn:
        await conn.execute("SELECT pg_advisory_lock(%s)", (_LOCK,))
        try:
            await conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())")
            done = {r[0] for r in await (await conn.execute("SELECT version FROM schema_migrations")).fetchall()}
            for path in sorted(MIGRATIONS.glob("*.sql")):
                version = path.stem
                if version in done:
                    continue
                log.info("applying migration %s", version)
                async with conn.transaction():
                    await conn.execute(path.read_text(encoding="utf-8"))
                    await conn.execute("INSERT INTO schema_migrations (version) VALUES (%s)", (version,))
                applied.append(version)
        finally:
            await conn.execute("SELECT pg_advisory_unlock(%s)", (_LOCK,))
    return applied


def migrations_dir() -> Path:
    return MIGRATIONS
