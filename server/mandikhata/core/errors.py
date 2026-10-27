"""Business errors. The API turns them into JSON; the voice agent speaks `say`."""

from __future__ import annotations


class AppError(Exception):
    status = 400
    code = "bad_request"

    def __init__(self, message: str, *, code: str | None = None, say: str | None = None, data: dict | None = None, status: int | None = None) -> None:
        super().__init__(message)
        self.message = message
        if code:
            self.code = code
        if status:
            self.status = status
        self.say = say or message  # Hinglish line for the voice agent
        self.data = data or {}

    def body(self) -> dict:
        return {"error": {"code": self.code, "message": self.message, **({"data": self.data} if self.data else {})}}


class NotFound(AppError):
    status = 404
    code = "not_found"


class Conflict(AppError):
    status = 409
    code = "conflict"


class Unauthorized(AppError):
    status = 401
    code = "unauthorized"


class Forbidden(AppError):
    status = 403
    code = "forbidden"


class TooMany(AppError):
    status = 429
    code = "rate_limited"


class Invalid(AppError):
    status = 422
    code = "invalid"


class PartyPhoneRequired(AppError):
    """Udhaar needs a reachable party. The client should ask for the number (see data)."""

    status = 422
    code = "party_phone_required"
