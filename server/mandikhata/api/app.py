"""FastAPI application: middleware, error handling, health checks and routers."""

from __future__ import annotations

import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from ..core import db, log
from ..core import redis as r
from ..core.config import settings
from ..core.errors import AppError
from ..worker import queue
from .routes import auth, bills, books, core, events, ops, parties, share

logger = logging.getLogger("api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = settings()
    if s.auto_migrate:
        applied = await db.migrate()
        if applied:
            logger.info("migrations applied: %s", ", ".join(applied))
    await db.open_pool()
    yield
    await db.close_pool()
    await queue.close()
    await r.close()


def create_app() -> FastAPI:
    s = settings()
    app = FastAPI(
        title="MandiKhata API",
        version="1.0",
        description="Bills, khata, ledgers, reports and the voice agent for mandi traders.",
        lifespan=lifespan,
        docs_url=None if s.is_prod else "/docs",
        redoc_url=None,
    )
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "If-None-Match", "X-Client"],
        expose_headers=["ETag", "X-Request-Id"],
    )

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
        token = log.request_id.set(rid)
        start = time.perf_counter()
        try:
            response = await call_next(request)
        finally:
            log.request_id.reset(token)
        ms = round((time.perf_counter() - start) * 1000, 1)
        response.headers["X-Request-Id"] = rid
        response.headers["Server-Timing"] = f"app;dur={ms}"
        if request.url.path not in ("/health",):
            logger.info("%s %s %s %sms", request.method, request.url.path, response.status_code, ms, extra={"path": request.url.path, "status": response.status_code, "ms": ms})
        return response

    @app.exception_handler(AppError)
    async def app_error(_: Request, e: AppError):
        return JSONResponse(e.body(), status_code=e.status)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, e: RequestValidationError):
        first = e.errors()[0] if e.errors() else {}
        field = ".".join(str(x) for x in first.get("loc", [])[1:])
        return JSONResponse({"error": {"code": "invalid", "message": f"{field}: {first.get('msg', 'invalid')}" if field else "Invalid request", "data": {"errors": e.errors()}}}, status_code=422)

    @app.get("/health", tags=["system"])
    async def health():
        return {"ok": True}

    @app.get("/ready", tags=["system"])
    async def ready():
        out = {"db": False, "redis": False, "scheduler": False}
        try:
            async with db.read() as conn:
                out["db"] = await db.val(conn, "SELECT 1") == 1
        except Exception:
            pass
        try:
            out["redis"] = bool(await r.client().ping())
            out["scheduler"] = bool(await r.client().get("hb:scheduler"))
        except Exception:
            pass
        return JSONResponse(out, status_code=200 if out["db"] and out["redis"] else 503)

    for router in (auth.router, core.router, parties.router, bills.router, books.router, ops.router, share.router, events.router):
        app.include_router(router)
    return app


app = create_app()
