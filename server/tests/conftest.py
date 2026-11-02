"""Test setup: a separate database (mandikhata_test) and Redis db 1, loaded with the demo data.

Needs the compose Postgres + Redis running:  docker compose up -d postgres redis
"""

from __future__ import annotations

import os

os.environ.update(
    {
        "DATABASE_URL": os.environ.get("TEST_DATABASE_URL", "postgresql://mandi:mandi@127.0.0.1:5435/mandikhata_test?connect_timeout=10"),
        "REDIS_URL": os.environ.get("TEST_REDIS_URL", "redis://127.0.0.1:6381/1"),
        "DEMO_TODAY": "2026-11-21",
        "DEV_EXPOSE_OTP": "true",
        "RESEND_API_KEY": "",
        "AUTO_MIGRATE": "false",
        "ENV": "dev",
    }
)

import mandikhata  # noqa: E402,F401  (sets the Windows event-loop policy)
import psycopg  # noqa: E402
import pytest  # noqa: E402

from mandikhata.core import db  # noqa: E402
from mandikhata.core import redis as r  # noqa: E402
from mandikhata.core.config import settings  # noqa: E402


async def _create_test_db() -> None:
    url = settings().database_url
    admin = url.replace("/mandikhata_test", "/postgres")
    async with await psycopg.AsyncConnection.connect(admin, autocommit=True) as conn:
        exists = await (await conn.execute("SELECT 1 FROM pg_database WHERE datname = 'mandikhata_test'")).fetchone()
        if exists:
            await conn.execute("DROP DATABASE mandikhata_test WITH (FORCE)")
        await conn.execute("CREATE DATABASE mandikhata_test")


@pytest.fixture(scope="session", autouse=True)
async def database():
    await _create_test_db()
    await db.migrate()
    await db.open_pool(max_size=5)
    await r.client().flushdb()
    yield
    await db.close_pool()
    await r.close()


@pytest.fixture
async def demo():
    """A fresh copy of the demo firm for each test that changes data."""
    from mandikhata import seed

    await seed.seed(reset=True)
    async with db.tx() as conn:  # OTP cooldown / rate-limit state from earlier tests
        await db.run(conn, "DELETE FROM otp_codes")
    await r.client().flushdb()
    return seed.FIRM_ID


@pytest.fixture
async def client():
    import httpx

    from mandikhata.api.app import app

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as c:
        yield c


async def login(client, identifier: str = "9812000045") -> dict:
    s = (await client.post("/auth/login/start", json={"identifier": identifier})).json()
    v = await client.post("/auth/login/verify", json={"identifier": identifier, "code": s["devCode"]})
    assert v.status_code == 200, v.text
    return {"Authorization": f"Bearer {v.json()['accessToken']}"}
