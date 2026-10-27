"""`python -m mandikhata.migrate` — apply pending SQL migrations (the compose `migrate` service)."""

from __future__ import annotations

import asyncio
import logging

from .core import db, log


async def main() -> None:
    log.setup("migrate", json_logs=False)
    applied = await db.migrate()
    logging.getLogger("migrate").info("applied: %s", ", ".join(applied) if applied else "nothing (up to date)")


if __name__ == "__main__":
    asyncio.run(main())
