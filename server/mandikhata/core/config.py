"""Settings from environment variables (and server/.env in development)."""

from __future__ import annotations

from datetime import date
from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")

    env: str = "dev"
    app_url: str = "http://localhost:3000"
    cors_origins: str = "http://localhost:3000"

    database_url: str = "postgresql://mandi:mandi@127.0.0.1:5435/mandikhata?connect_timeout=10"
    db_pool_min: int = 1
    db_pool_max: int = 10
    redis_url: str = "redis://127.0.0.1:6381/0"
    auto_migrate: bool = True

    jwt_secret: str = "dev-only-secret-change-me-dev-only-secret-change-me"
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    cookie_secure: bool = False
    dev_expose_otp: bool = False

    resend_api_key: str = ""
    email_from: str = "MandiKhata <onboarding@resend.dev>"
    email_daily_cap: int = 90

    livekit_url: str = ""
    livekit_api_key: str = ""
    livekit_api_secret: str = ""
    agent_name: str = "munim"

    cache_ttl_seconds: int = 300

    demo_today: date | None = None
    demo_owner_email: str = "owner@example.com"
    demo_owner_phone: str = "9812000045"

    @field_validator("demo_today", mode="before")
    @classmethod
    def _empty_date(cls, v):
        return v or None

    @property
    def is_prod(self) -> bool:
        return self.env == "prod"

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def check(self) -> None:
        """Refuse to start production with development secrets."""
        if self.is_prod:
            if "change-me" in self.jwt_secret or len(self.jwt_secret) < 32:
                raise RuntimeError("Set a strong JWT_SECRET for production")
            if self.dev_expose_otp:
                raise RuntimeError("DEV_EXPOSE_OTP must be false in production")


@lru_cache
def settings() -> Settings:
    s = Settings()
    s.check()
    return s
