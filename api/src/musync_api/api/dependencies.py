from __future__ import annotations

import threading
from collections.abc import Callable
from functools import lru_cache

from fastapi import Depends, Request

from musync_api import configs, db, exceptions, models, services
from musync_api.api.middleware import SlidingWindowRateLimiter


@lru_cache
def get_config() -> configs.MuSyncConfig:
    return configs.get_config()


@lru_cache
def get_database() -> db.MuSyncDatabase:
    return db.MuSyncDatabase(get_config().auth.db_path)


@lru_cache
def get_auth_service() -> services.AuthService:
    return services.AuthService(config=get_config(), db=get_database())


@lru_cache
def get_catalog_service() -> services.ITunesCatalogService:
    return services.ITunesCatalogService()


@lru_cache
def get_youtube_provider() -> services.YouTubeDownloadProvider:
    return services.YouTubeDownloadProvider()


@lru_cache
def get_navidrome_service() -> services.NavidromeService:
    return services.NavidromeService(musync_config=get_config())


@lru_cache
def get_mutagen_wrapper() -> services.MutagenWrapper:
    return services.MutagenWrapper()


@lru_cache
def get_download_semaphore() -> threading.BoundedSemaphore:
    return threading.BoundedSemaphore(get_config().api.max_concurrent_downloads)


@lru_cache
def get_rate_limiter() -> SlidingWindowRateLimiter:
    return SlidingWindowRateLimiter(window_seconds=60)


def reset_dependencies() -> None:
    """Clear all cached dependency singletons (intended for isolated tests)."""
    for fn in (
        get_config,
        get_database,
        get_auth_service,
        get_catalog_service,
        get_youtube_provider,
        get_navidrome_service,
        get_mutagen_wrapper,
        get_download_semaphore,
        get_rate_limiter,
    ):
        fn.cache_clear()


def get_client_ip(request: Request, config: configs.MuSyncConfig) -> str:
    """Best-effort client IP for rate limiting and session audit logs.

    Precedence (when ``API_TRUST_PROXY_HEADERS`` is on):
    1. ``CF-Connecting-IP`` — set by Cloudflare, which overwrites any client-supplied value.
    2. ``X-Real-IP`` — set by Nginx Proxy Manager to the connecting peer (not client-controlled).
    3. First ``X-Forwarded-For`` hop — appended-to by proxies, so its first entry *can* be
       forged by clients; used only when no proxy sets one of the headers above.
    """
    if config.api.trust_proxy_headers:
        cf_ip = request.headers.get("cf-connecting-ip")
        if cf_ip:
            return cf_ip.strip()
        real_ip = request.headers.get("x-real-ip")
        if real_ip:
            return real_ip.strip()
        forwarded_for = request.headers.get("x-forwarded-for")
        if forwarded_for:
            return forwarded_for.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def get_current_user(
    request: Request,
    config: configs.MuSyncConfig = Depends(get_config),
    auth_service: services.AuthService = Depends(get_auth_service),
) -> models.UserInfo:
    """Require a valid, active, 2FA-verified session cookie."""
    token = request.cookies.get(config.auth.cookie_name)
    user = auth_service.validate_session(token)
    if user is None:
        raise exceptions.AuthenticationError("Authentication required.")
    return user


def require_admin(
    user: models.UserInfo = Depends(get_current_user),
) -> models.UserInfo:
    """Require an authenticated family administrator."""
    if user.role != "admin":
        raise exceptions.AuthorizationError("Administrator privileges required.")
    return user


def rate_limit(bucket: str) -> Callable[..., None]:
    """Dependency factory enforcing per-IP sliding-window rate limits."""

    def _enforce(
        request: Request,
        config: configs.MuSyncConfig = Depends(get_config),
        limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
    ) -> None:
        limits = {
            "auth": config.api.rate_limit_auth_per_minute,
            "download": config.api.rate_limit_download_per_minute,
            "api": config.api.rate_limit_api_per_minute,
        }
        limit = limits.get(bucket, config.api.rate_limit_api_per_minute)
        client_ip = get_client_ip(request, config)
        allowed, retry_after = limiter.check(bucket, client_ip, limit)
        if not allowed:
            raise exceptions.RateLimitError(
                f"Too many requests. Please wait {retry_after} seconds and try again."
            )

    return _enforce
