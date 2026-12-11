from __future__ import annotations

import logging
import os
import secrets
from pathlib import Path

from dotenv import load_dotenv

from musync_api.configs.api import ApiConfig
from musync_api.configs.auth import AuthConfig
from musync_api.configs.navidrome import NavidromeConfig

logging.basicConfig(
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    level=logging.INFO,
)
logger = logging.getLogger("musync_api.configs")


class MuSyncConfig:
    """Aggregated runtime configuration for the MuSync API."""

    def __init__(
        self,
        env: str,
        api: ApiConfig,
        auth: AuthConfig,
        navidrome: NavidromeConfig,
    ) -> None:
        self.env = env
        self.api = api
        self.auth = auth
        self.navidrome = navidrome


def _get_default_env_file() -> Path:
    """Resolve the environment-specific .env file relative to the API root."""
    env_name = os.environ.get("MUSYNC_ENV", "development").strip() or "development"
    module_path = Path(__file__).resolve()
    try:
        api_root = module_path.parents[3]
        candidate = api_root / f".env.{env_name}"
        if candidate.exists():
            return candidate
        fallback = api_root / ".env"
        if fallback.exists():
            return fallback
        return candidate
    except IndexError:
        return Path.cwd() / f".env.{env_name}"


def _load_dotenv() -> None:
    """Load local .env file without overriding explicit process environment variables."""
    env_file = _get_default_env_file()
    if env_file.exists():
        load_dotenv(dotenv_path=env_file, override=False)


def _ensure_secret_key(env_name: str, auth_config: AuthConfig) -> None:
    """Validate MUSYNC_SECRET_KEY in production or generate an ephemeral dev key."""
    if len(auth_config.secret_key) >= 32:
        return
    if env_name == "production":
        raise RuntimeError(
            "MUSYNC_SECRET_KEY must be set to a cryptographically strong string "
            "(at least 32 characters) in production."
        )
    logger.warning(
        "MUSYNC_SECRET_KEY is unset or shorter than 32 chars; generating ephemeral "
        "development key (encrypted TOTP secrets will not survive restart until set)."
    )
    auth_config.secret_key = secrets.token_urlsafe(48)


def _build_musync_config() -> MuSyncConfig:
    _load_dotenv()
    env_name = os.environ.get("MUSYNC_ENV", "development").strip().lower() or "development"

    api_config = ApiConfig()
    # Enable interactive Swagger docs automatically in development unless overridden.
    if env_name != "production" and "API_DOCS_ENABLED" not in os.environ:
        api_config.docs_enabled = True

    auth_config = AuthConfig()
    _ensure_secret_key(env_name, auth_config)

    navidrome_config = NavidromeConfig()

    return MuSyncConfig(
        env=env_name,
        api=api_config,
        auth=auth_config,
        navidrome=navidrome_config,
    )


_config: MuSyncConfig | None = None


def get_config() -> MuSyncConfig:
    """Lazily build and cache the application configuration."""
    global _config
    if _config is None:
        _config = _build_musync_config()
    return _config


def reset_config() -> None:
    """Clear the cached configuration singleton (intended for tests)."""
    global _config
    _config = None


__all__ = [
    "ApiConfig",
    "AuthConfig",
    "MuSyncConfig",
    "NavidromeConfig",
    "get_config",
    "reset_config",
]
