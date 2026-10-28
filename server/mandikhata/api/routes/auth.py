"""/auth — email OTP sign-up and login, refresh, logout."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response
from pydantic import EmailStr

from ...core.config import settings
from ...services import auth
from ...services.common import Ctx
from ..deps import Model, client_ip, ctx, json

router = APIRouter(prefix="/auth", tags=["auth"])
COOKIE = "mk_refresh"


class SignupStart(Model):
    name: str
    email: EmailStr
    phone: str
    firm_name: str | None = None
    mandi: str = ""
    accept_terms: bool = False


class Verify(Model):
    email: str | None = None
    identifier: str | None = None
    code: str


class LoginStart(Model):
    identifier: str  # email or 10-digit mobile number


class RefreshBody(Model):
    refresh_token: str | None = None


def _with_session(request: Request, result: dict) -> Response:
    """Refresh token goes in an httpOnly cookie for the browser; mobile clients (X-Client: mobile) get it in the body."""
    s = settings()
    mobile = request.headers.get("x-client") == "mobile"
    body = {k: v for k, v in result.items() if mobile or k != "refreshToken"}
    resp = json(body)
    resp.set_cookie(COOKIE, result["refreshToken"], httponly=True, secure=s.cookie_secure, samesite="lax", max_age=s.refresh_token_days * 86400, path="/auth")
    return resp


@router.post("/signup/start", summary="Send a sign-up code to the email (mobile + email are both required)")
async def signup_start(body: SignupStart, request: Request):
    return await auth.signup_start(name=body.name, email=body.email, phone=body.phone, firm_name=body.firm_name, mandi=body.mandi, accept_terms=body.accept_terms, ip=client_ip(request))


@router.post("/signup/verify", summary="Check the code, create the firm and owner, log in")
async def signup_verify(body: Verify, request: Request):
    result = await auth.signup_verify(email=body.email or body.identifier or "", code=body.code, user_agent=request.headers.get("user-agent", ""), ip=client_ip(request))
    return _with_session(request, result)


@router.post("/login/start", summary="Send a login code to the account's email (identify by email or mobile)")
async def login_start(body: LoginStart, request: Request):
    return await auth.login_start(identifier=body.identifier, ip=client_ip(request))


@router.post("/login/verify")
async def login_verify(body: Verify, request: Request):
    result = await auth.login_verify(identifier=body.identifier or body.email or "", code=body.code, user_agent=request.headers.get("user-agent", ""), ip=client_ip(request))
    return _with_session(request, result)


@router.post("/refresh", summary="New access token (rotates the refresh token)")
async def refresh(request: Request, body: RefreshBody | None = None):
    # An explicitly sent token (mobile) wins over the cookie (browser).
    token = (body.refresh_token if body and body.refresh_token else None) or request.cookies.get(COOKIE)
    return _with_session(request, await auth.refresh(token or ""))


@router.post("/logout")
async def logout(request: Request, everywhere: bool = False, c: Ctx = Depends(ctx)):
    await auth.logout(request.cookies.get(COOKIE), session_id=c.extra.get("sid"), everywhere_user=c.user_id if everywhere else None)
    resp = json({"ok": True})
    resp.delete_cookie(COOKIE, path="/auth")
    return resp
