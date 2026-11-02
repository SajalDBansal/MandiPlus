"""Voice agent service: `python -m mandikhata.agent start` (or `dev` / `console`)."""

from ..core import log
from ..core.config import settings
from .worker import cli, server

if __name__ == "__main__":
    log.setup("agent", json_logs=settings().is_prod)
    cli.run_app(server)
