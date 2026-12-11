from __future__ import annotations

import json
from typing import Annotated, Any

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class ApiConfig(BaseSettings):
    """HTTP server, CORS, and resource protection settings."""

    host: str = Field(
        default="0.0.0.0",
        validation_alias="API_HOST",
    )
    port: int = Field(
        default=8000,
        ge=1,
        le=65535,
        validation_alias="API_PORT",
    )
    reload: bool = Field(
        default=False,
        validation_alias="API_RELOAD",
    )
    docs_enabled: bool = Field(
        default=False,
        validation_alias="API_DOCS_ENABLED",
    )
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default=["http://localhost:3000", "http://127.0.0.1:3000"],
        validation_alias="API_CORS_ORIGINS",
    )
    max_concurrent_downloads: int = Field(
        default=2,
        ge=1,
        le=8,
        validation_alias="API_MAX_CONCURRENT_DOWNLOADS",
    )
    rate_limit_auth_per_minute: int = Field(
        default=15,
        ge=1,
        validation_alias="API_RATE_LIMIT_AUTH_PER_MINUTE",
    )
    rate_limit_download_per_minute: int = Field(
        default=10,
        ge=1,
        validation_alias="API_RATE_LIMIT_DOWNLOAD_PER_MINUTE",
    )
    rate_limit_api_per_minute: int = Field(
        default=120,
        ge=10,
        validation_alias="API_RATE_LIMIT_API_PER_MINUTE",
    )
    trust_proxy_headers: bool = Field(
        default=True,
        validation_alias="API_TRUST_PROXY_HEADERS",
    )

    model_config = SettingsConfigDict(
        env_prefix="API_",
        case_sensitive=True,
        extra="ignore",
    )

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: Any) -> list[str]:
        """Support both comma-separated strings and JSON arrays for CORS origins."""
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return []
            if stripped.startswith("["):
                parsed = json.loads(stripped)
                return [str(origin).strip().rstrip("/") for origin in parsed if str(origin).strip()]
            return [origin.strip().rstrip("/") for origin in stripped.split(",") if origin.strip()]
        if isinstance(value, list):
            return [str(origin).strip().rstrip("/") for origin in value if str(origin).strip()]
        return []
