"""Passwordless email login.

Sign-up needs name, 10-digit mobile number, email and the firm name; the code
goes to the email (Resend). Login accepts the email OR the mobile number and
always sends the code to the account's email.

Tokens: a 15-minute access JWT (Authorization: Bearer) and a rotating refresh
token kept in an httpOnly cookie (only its SHA-256 hash is stored).
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import re
import secrets
from datetime import date, timedelta

import jwt

from ..core import db, ids
from ..core.config import settings
from ..core.dates import now, today
from ..core.errors import Conflict, Forbidden, Invalid, NotFound, TooMany, Unauthorized
from ..core.redis import hit_limit
from . import firms, mail
from .common import Ctx, log_activity

log = logging.getLogger("auth")

OTP_MINUTES = 10
OTP_MAX_ATTEMPTS = 5
OTP_RESEND_SECONDS = 60


# ------------------------------------------------------------------ validation


def normalize_phone(raw: str) -> str:
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if not re.fullmatch(r"[6-9]\d{9}", digits):
        raise Invalid("Enter a valid 10-digit Indian mobile number", code="invalid_phone", say="Mobile number 10 digit ka hona chahiye.")
    return digits


def normalize_email(raw: str) -> str:
    email = (raw or "").strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise Invalid("Enter a valid email address", code="invalid_email")
    return email


def mask_email(email: str) -> str:
    user, _, domain = email.partition("@")
    return f"{user[:2]}{'•' * max(1, len(user) - 2)}@{domain}"


def _hash_code(email: str, purpose: str, code: str) -> str:
    return hmac.new(settings().jwt_secret.encode(), f"{email}|{purpose}|{code}".encode(), hashlib.sha256).hexdigest()


def _sha(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# ------------------------------------------------------------------ OTP


async def _issue_otp(conn: db.Conn, email: str, purpose: str, ip: str, payload: dict | None, name: str | None) -> dict:
    if await hit_limit(f"otp:email:{email}", 5, 3600) or await hit_limit(f"otp:ip:{ip}", 20, 3600):
        raise TooMany("Too many codes requested. Try again in an hour.")
    last = await db.one(conn, "SELECT created_at FROM otp_codes WHERE email = %s AND purpose = %s ORDER BY created_at DESC LIMIT 1", email, purpose)
    if last and (now() - last["created_at"]).total_seconds() < OTP_RESEND_SECONDS:
        wait = OTP_RESEND_SECONDS - int((now() - last["created_at"]).total_seconds())
        raise TooMany(f"Please wait {wait} seconds before asking for a new code.", data={"retryAfter": wait})
    code = f"{secrets.randbelow(1_000_000):06d}"
    from ..core.jsonx import dumps

    await db.run(
        conn,
        "INSERT INTO otp_codes (email, purpose, code_hash, payload, expires_at) VALUES (%s, %s, %s, %s::jsonb, %s)",
        email,
        purpose,
        _hash_code(email, purpose, code),
        dumps(payload).decode() if payload else None,
        now() + timedelta(minutes=OTP_MINUTES),
    )
    return {"code": code, "name": name}


async def _send_otp(email: str, purpose: str, code: str, name: str | None) -> None:
    subject, body, text = mail.otp(code, purpose, name)
    if settings().dev_expose_otp:
        log.warning("DEV OTP for %s (%s): %s", email, purpose, code)
    # Sent inline (not via the worker): the person is waiting for it.
    await mail.send(email, subject, body, template=f"otp_{purpose}", critical=True, text=text)


async def _consume_otp(conn: db.Conn, email: str, purpose: str, code: str) -> dict:
    row = await db.one(
        conn,
        """SELECT * FROM otp_codes WHERE email = %s AND purpose = %s AND consumed_at IS NULL
           ORDER BY created_at DESC LIMIT 1 FOR UPDATE""",
        email,
        purpose,
    )
    if not row or row["expires_at"] < now():
        raise Unauthorized("The code has expired. Ask for a new one.", code="otp_expired")
    if row["attempts"] >= OTP_MAX_ATTEMPTS:
        raise TooMany("Too many wrong tries. Ask for a new code.", code="otp_locked")
    if not hmac.compare_digest(row["code_hash"], _hash_code(email, purpose, (code or "").strip())):
        await db.run(conn, "UPDATE otp_codes SET attempts = attempts + 1 WHERE id = %s", row["id"])
        left = OTP_MAX_ATTEMPTS - row["attempts"] - 1
        raise Unauthorized(f"Wrong code. {left} tries left.", code="otp_wrong", data={"triesLeft": left})
    await db.run(conn, "UPDATE otp_codes SET consumed_at = now() WHERE id = %s", row["id"])
    return row


# ------------------------------------------------------------------ sign-up


async def signup_start(*, name: str, email: str, phone: str, firm_name: str | None = None, mandi: str = "", accept_terms: bool, ip: str) -> dict:
    if not accept_terms:
        raise Invalid("Please accept the terms and privacy policy", code="terms_required")
    if len((name or "").strip()) < 2:
        raise Invalid("Your name is needed")
    firm_name = (firm_name or "").strip() or name.strip() + "'s firm"  # the sign-up screen names the firm after the code step
    email, phone = normalize_email(email), normalize_phone(phone)
    async with db.tx() as conn:
        taken = await db.one(conn, "SELECT email, phone FROM users WHERE email = %s OR phone = %s", email, phone)
        if taken:
            what = "email" if taken["email"] == email else "mobile number"
            raise Conflict(f"This {what} is already registered. Log in instead.", code="already_registered")
        payload = {"name": name.strip(), "phone": phone, "firmName": firm_name.strip(), "mandi": (mandi or "").strip()}
        otp = await _issue_otp(conn, email, "signup", ip, payload, name.strip())
    await _send_otp(email, "signup", otp["code"], name)
    return _otp_response(email, otp["code"])


def _otp_response(email: str, code: str) -> dict:
    out = {"sent": True, "email": mask_email(email), "expiresIn": OTP_MINUTES * 60, "resendIn": OTP_RESEND_SECONDS}
    if settings().dev_expose_otp:
        out["devCode"] = code
    return out


def _initials(name: str) -> str:
    parts = [p for p in re.split(r"\s+", name.strip()) if p]
    return "".join(p[0] for p in parts[:2]).upper() or "MK"


def _fy(d: date) -> str:
    start = d.year if d.month >= 4 else d.year - 1
    return f"{start}–{str(start + 1)[-2:]}"


async def signup_verify(*, email: str, code: str, user_agent: str, ip: str) -> dict:
    email = normalize_email(email)
    async with db.tx() as conn:
        otp = await _consume_otp(conn, email, "signup", code)
        p = otp["payload"] or {}
        if await db.one(conn, "SELECT 1 FROM users WHERE email = %s OR phone = %s", email, p.get("phone")):
            raise Conflict("This account already exists. Log in instead.", code="already_registered")
        firm_id, user_id = ids.new("f"), ids.new("u")
        t = today()
        settings_json = firms.merged_settings({})
        from ..core.jsonx import dumps

        await db.run(
            conn,
            """INSERT INTO firms (id, name, short_name, mandi, phone, financial_year, opening_date, settings)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb)""",
            firm_id,
            p["firmName"],
            _initials(p["firmName"]),
            p.get("mandi", ""),
            p["phone"],
            _fy(t),
            t,
            dumps(settings_json).decode(),
        )
        await db.run(
            conn,
            """INSERT INTO users (id, firm_id, name, email, phone, role, role_label, email_verified_at, terms_accepted_at, last_login_at)
               VALUES (%s, %s, %s, %s, %s, 'owner', 'Owner', now(), now(), now())""",
            user_id,
            firm_id,
            p["name"],
            email,
            p["phone"],
        )
        await firms.sync_schedules(conn, firm_id, settings_json)
        ctx = Ctx(firm_id, user_id, p["name"], "owner", "manual")
        await log_activity(conn, ctx, "system", f"Account created · {p['name']}", f"Owner · {mask_email(email)} · +91 {p['phone'][:5]} {p['phone'][5:]}")
        return await _start_session(conn, user_id, user_agent, ip)


# ------------------------------------------------------------------ login


async def _find_user(conn: db.Conn, identifier: str) -> dict | None:
    ident = (identifier or "").strip()
    if "@" in ident:
        return await db.one(conn, "SELECT * FROM users WHERE email = %s", normalize_email(ident))
    return await db.one(conn, "SELECT * FROM users WHERE phone = %s", normalize_phone(ident))


async def login_start(*, identifier: str, ip: str) -> dict:
    async with db.tx() as conn:
        user = await _find_user(conn, identifier)
        if not user:
            raise NotFound("No account with this email or mobile number. Sign up first.", code="no_account")
        if user["disabled_at"]:
            raise Forbidden("This account is switched off. Ask the firm owner.")
        otp = await _issue_otp(conn, user["email"], "login", ip, None, user["name"])
    await _send_otp(user["email"], "login", otp["code"], user["name"])
    return _otp_response(user["email"], otp["code"])


async def login_verify(*, identifier: str, code: str, user_agent: str, ip: str) -> dict:
    async with db.tx() as conn:
        user = await _find_user(conn, identifier)
        if not user:
            raise NotFound("No account with this email or mobile number.", code="no_account")
        await _consume_otp(conn, user["email"], "login", code)
        await db.run(conn, "UPDATE users SET last_login_at = now(), email_verified_at = coalesce(email_verified_at, now()) WHERE id = %s", user["id"])
        return await _start_session(conn, user["id"], user_agent, ip)


# ------------------------------------------------------------------ sessions & tokens


def _access_token(user: dict, session_id: str) -> str:
    s = settings()
    payload = {
        "sub": user["id"],
        "firm": user["firm_id"],
        "role": user["role"],
        "name": user["name"],
        "sid": session_id,
        "iat": now(),
        "exp": now() + timedelta(minutes=s.access_token_minutes),
    }
    return jwt.encode(payload, s.jwt_secret, algorithm="HS256")


async def _start_session(conn: db.Conn, user_id: str, user_agent: str, ip: str) -> dict:
    user = await db.one(conn, "SELECT * FROM users WHERE id = %s", user_id)
    refresh = secrets.token_urlsafe(48)
    sid = ids.new("s")
    await db.run(
        conn,
        "INSERT INTO sessions (id, user_id, refresh_hash, user_agent, ip, expires_at) VALUES (%s, %s, %s, %s, %s, %s)",
        sid,
        user_id,
        _sha(refresh),
        (user_agent or "")[:200],
        ip,
        now() + timedelta(days=settings().refresh_token_days),
    )
    return {"accessToken": _access_token(user, sid), "refreshToken": refresh, "expiresIn": settings().access_token_minutes * 60, "user": public_user(user)}


async def refresh(refresh_token: str) -> dict:
    """Rotate: the old refresh token stops working the moment a new one is issued."""
    if not refresh_token:
        raise Unauthorized("Not logged in")
    async with db.tx() as conn:
        sess = await db.one(conn, "SELECT * FROM sessions WHERE refresh_hash = %s FOR UPDATE", _sha(refresh_token))
        if not sess or sess["revoked_at"] or sess["expires_at"] < now():
            raise Unauthorized("Session expired. Log in again.", code="session_expired")
        user = await db.one(conn, "SELECT * FROM users WHERE id = %s", sess["user_id"])
        if not user or user["disabled_at"]:
            raise Unauthorized("Account is switched off")
        new_refresh = secrets.token_urlsafe(48)
        await db.run(conn, "UPDATE sessions SET refresh_hash = %s, last_used_at = now() WHERE id = %s", _sha(new_refresh), sess["id"])
        return {"accessToken": _access_token(user, sess["id"]), "refreshToken": new_refresh, "expiresIn": settings().access_token_minutes * 60, "user": public_user(user)}


async def logout(refresh_token: str | None, session_id: str | None = None, everywhere_user: str | None = None) -> None:
    async with db.tx() as conn:
        if everywhere_user:
            await db.run(conn, "UPDATE sessions SET revoked_at = now() WHERE user_id = %s AND revoked_at IS NULL", everywhere_user)
        elif refresh_token:
            await db.run(conn, "UPDATE sessions SET revoked_at = now() WHERE refresh_hash = %s", _sha(refresh_token))
        elif session_id:
            await db.run(conn, "UPDATE sessions SET revoked_at = now() WHERE id = %s", session_id)


def decode_access(token: str) -> dict:
    try:
        return jwt.decode(token, settings().jwt_secret, algorithms=["HS256"])
    except jwt.ExpiredSignatureError:
        raise Unauthorized("Token expired", code="token_expired")
    except jwt.PyJWTError:
        raise Unauthorized("Invalid token")


def public_user(u: dict) -> dict:
    return {
        "id": u["id"],
        "firmId": u["firm_id"],
        "name": u["name"],
        "initials": _initials(u["name"]),
        "role": u["role"],
        "roleLabel": u["role_label"] or u["role"].title(),
        "email": u["email"],
        "phone": u["phone"],
        "voice": u["voice"],
    }


# ------------------------------------------------------------------ team


async def invite(ctx: Ctx, *, name: str, email: str, phone: str, role: str = "staff") -> dict:
    if not ctx.is_owner:
        raise Forbidden("Only the owner can add people")
    email, phone = normalize_email(email), normalize_phone(phone)
    async with db.tx() as conn:
        if await db.one(conn, "SELECT 1 FROM users WHERE email = %s OR phone = %s", email, phone):
            raise Conflict("Someone with this email or mobile number already has an account")
        uid = ids.new("u")
        await db.run(
            conn,
            "INSERT INTO users (id, firm_id, name, email, phone, role, role_label) VALUES (%s, %s, %s, %s, %s, %s, %s)",
            uid,
            ctx.firm_id,
            name.strip(),
            email,
            phone,
            role,
            "Owner" if role == "owner" else "Staff",
        )
        firm = await firms.get(conn, ctx.firm_id)
        await log_activity(conn, ctx, "system", f"{name} added as {role}", mask_email(email))
        user = await db.one(conn, "SELECT * FROM users WHERE id = %s", uid)
    from ..worker.queue import enqueue

    subject, body = mail.invite(name, firm["name"], ctx.who, settings().app_url)
    await enqueue("send_email", to=email, subject=subject, html=body, template="invite", firm_id=ctx.firm_id)
    return public_user(user)
