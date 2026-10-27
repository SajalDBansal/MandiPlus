"""MandiKhata backend.

One codebase, four processes (see docker-compose.yml):
  mandikhata.api        HTTP API for the web / mobile apps
  mandikhata.worker     background jobs (emails, reports, reminders)
  mandikhata.scheduler  enqueues recurring and due jobs
  mandikhata.agent      Munim, the LiveKit voice agent

All four share `core` (infrastructure), `domain` (pure maths) and `services`
(business rules), so a bill made by voice, by the form or by a job follows the
same code path.
"""

import asyncio
import sys

# psycopg's async driver needs the selector event loop on Windows (local dev only).
if sys.platform == "win32":  # pragma: no cover
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
