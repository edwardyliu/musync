from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class AuthConfig(BaseSettings):
    """Authentication, session cookie, and TOTP 2FA configuration."""

    db_path: str = Field(
        default=(Path.cwd() / "data" / "musync.db").as_posix(),
        validation_alias="MUSYNC_DB_PATH",
    )
    secret_key: str = Field(
        default="",
        validation_alias="MUSYNC_SECRET_KEY",
    )
    totp_issuer: str = Field(
        default="MuSync",
        validation_alias="MUSYNC_TOTP_ISSUER",
    )
    session_ttl_hours: int = Field(
        default=168,
        ge=1,
        le=720,
        validation_alias="MUSYNC_SESSION_TTL_HOURS",
    )
    session_idle_ttl_hours: int = Field(
        default=48,
        ge=1,
        le=720,
        validation_alias="MUSYNC_SESSION_IDLE_TTL_HOURS",
    )
    challenge_ttl_seconds: int = Field(
        default=300,
        ge=60,
        le=900,
        validation_alias="MUSYNC_CHALLENGE_TTL_SECONDS",
    )
    invite_ttl_hours: int = Field(
        default=48,
        ge=1,
        le=168,
        validation_alias="MUSYNC_INVITE_TTL_HOURS",
    )
    cookie_name: str = Field(
        default="musync_session",
        validation_alias="MUSYNC_COOKIE_NAME",
    )
    cookie_secure: bool = Field(
        default=False,
        validation_alias="MUSYNC_COOKIE_SECURE",
    )
    cookie_samesite: Literal["lax", "strict", "none"] = Field(
        default="lax",
        validation_alias="MUSYNC_COOKIE_SAMESITE",
    )
    bootstrap_admin_username: str | None = Field(
        default=None,
        validation_alias="MUSYNC_ADMIN_USERNAME",
    )
    bootstrap_admin_password: str | None = Field(
        default=None,
        validation_alias="MUSYNC_ADMIN_PASSWORD",
    )

    model_config = SettingsConfigDict(
        case_sensitive=True,
        extra="ignore",
    )

    @field_validator("cookie_samesite", mode="before")
    @classmethod
    def normalize_samesite(cls, value: str) -> str:
        return value.lower().strip() if isinstance(value, str) else value
