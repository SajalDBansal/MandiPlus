"""API service: `python -m mandikhata.api`."""

from __future__ import annotations

import os
import sys

import uvicorn

from ..core import log
from ..core.config import settings


def main() -> None:
    s = settings()
    log.setup("api", json_logs=s.is_prod)
    uvicorn.run(
        "mandikhata.api.app:app",
        host=os.getenv("HOST", "0.0.0.0"),
        port=int(os.getenv("PORT", "8000")),
        workers=int(os.getenv("WEB_CONCURRENCY", "1")),
        proxy_headers=True,
        forwarded_allow_ips=os.getenv("FORWARDED_ALLOW_IPS", "127.0.0.1"),  # your proxy's IP in production
        log_config=None,
        access_log=False,
        # Linux: uvloop (fastest). Windows dev: "none" keeps our selector-loop policy (psycopg async needs it).
        loop="none" if sys.platform == "win32" else "auto",
    )


if __name__ == "__main__":
    main()
