"""Request dependencies: who is calling, cached JSON responses, request models."""

from __future__ import annotations

from fastapi import Depends, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from ..core import cache
from ..core.errors import Forbidden, Unauthorized
from ..core.jsonx import dumps
from ..services import auth
from ..services.common import Ctx

bearer = HTTPBearer(auto_error=False)


class Model(BaseModel):
    """Request bodies accept the web app's camelCase (and snake_case)."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")

    def data(self) -> dict:
        return self.model_dump(by_alias=True, exclude_unset=True)


def client_ip(request: Request) -> str:
    # Not X-Forwarded-For: anyone can send it. Uvicorn applies it only from FORWARDED_ALLOW_IPS.
    return request.client.host if request.client else "-"


async def ctx(request: Request, creds: HTTPAuthorizationCredentials | None = Depends(bearer)) -> Ctx:
    token = creds.credentials if creds else request.query_params.get("token")  # EventSource can't set headers
    if not token:
        raise Unauthorized("Log in first")
    claims = auth.decode_access(token)
    return Ctx(firm_id=claims["firm"], user_id=claims["sub"], who=claims.get("name", ""), role=claims.get("role", "staff"), source="manual", extra={"sid": claims.get("sid")})


async def owner(c: Ctx = Depends(ctx)) -> Ctx:
    if not c.is_owner:
        raise Forbidden("Only the owner can do this")
    return c


def json(data, status: int = 200, headers: dict | None = None) -> Response:
    return Response(content=dumps(data), status_code=status, media_type="application/json", headers=headers)


async def cached(request: Request, c: Ctx, produce, ttl: int | None = None) -> Response:
    """Serve a firm-scoped cached JSON body with an ETag (304 when unchanged)."""
    key = request.url.path + "?" + "&".join(f"{k}={v}" for k, v in sorted(request.query_params.items()) if k != "token")
    body = await cache.get_or_set(c.firm_id, key, produce, ttl)
    tag = cache.etag(body)
    headers = {"ETag": tag, "Cache-Control": "private, no-cache"}
    if request.headers.get("if-none-match") == tag:
        return Response(status_code=304, headers=headers)
    return Response(content=body, media_type="application/json", headers=headers)
