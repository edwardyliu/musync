from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

MAX_API_BODY_BYTES = 1 * 1024 * 1024  # 1 MB JSON payload ceiling
_STATE_CHANGING_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Attach defensive HTTP headers, enforce payload size cap, and verify Origin on mutations.

    The Origin check accepts (a) any configured CORS origin and (b) the request's own host.
    Behind the bundled UI proxy the ``Host`` header is the private ``musync-api:8000``
    address, so when ``trust_forwarded_host`` is enabled the browser-facing host from
    ``X-Forwarded-Host`` (always overwritten by ``ui/server/api-proxy.mjs``) also counts as
    same-origin. A cross-site attacker cannot influence either header from a victim's
    browser, so this keeps CSRF protection while removing the most common deployment
    misconfiguration (``API_CORS_ORIGINS`` not matching the public URL).
    """

    def __init__(
        self,
        app,
        allowed_origins: list[str] | None = None,
        trust_forwarded_host: bool = False,
    ) -> None:
        super().__init__(app)
        self._allowed_origins = {
            origin.rstrip("/").lower() for origin in (allowed_origins or []) if origin
        }
        self._trust_forwarded_host = trust_forwarded_host

    def _same_host_origins(self, request: Request) -> set[str]:
        hosts = [request.headers.get("host") or ""]
        if self._trust_forwarded_host:
            forwarded = request.headers.get("x-forwarded-host") or ""
            hosts.append(forwarded.split(",")[0])
        return {
            f"{scheme}://{host.strip().lower()}"
            for host in hosts
            if host.strip()
            for scheme in ("https", "http")
        }

    async def dispatch(self, request: Request, call_next) -> Response:  # type: ignore[override]
        # Reject oversized payloads before reading body into memory.
        content_length = request.headers.get("content-length")
        if content_length:
            try:
                if int(content_length) > MAX_API_BODY_BYTES:
                    return JSONResponse(
                        status_code=413,
                        content={"detail": "Request payload too large."},
                    )
            except ValueError:
                return JSONResponse(
                    status_code=400,
                    content={"detail": "Invalid Content-Length header."},
                )

        # Defense-in-depth CSRF check on browser-originated state-changing requests.
        if request.method.upper() in _STATE_CHANGING_METHODS:
            origin = request.headers.get("origin")
            if origin:
                normalized_origin = origin.rstrip("/").lower()
                if (
                    normalized_origin not in self._allowed_origins
                    and normalized_origin not in self._same_host_origins(request)
                ):
                    return JSONResponse(
                        status_code=403,
                        content={"detail": "Cross-origin request rejected."},
                    )

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )
        response.headers.setdefault(
            "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
        )
        response.headers.setdefault("X-Robots-Tag", "noindex, nofollow")

        # Every API response is per-user or time-sensitive: never let browsers, the
        # service worker, or intermediary proxies cache it unless a route opts in.
        response.headers.setdefault("Cache-Control", "no-store")
        path = request.url.path
        if path.startswith("/auth") or path.startswith("/admin"):
            response.headers["Cache-Control"] = "no-store"
            response.headers["Pragma"] = "no-cache"

        # Enable HSTS when served over HTTPS (directly or behind TLS-terminating proxy).
        forwarded_proto = request.headers.get("x-forwarded-proto", "").lower()
        if request.url.scheme == "https" or forwarded_proto == "https":
            response.headers.setdefault(
                "Strict-Transport-Security",
                "max-age=31536000; includeSubDomains",
            )

        return response


class SlidingWindowRateLimiter:
    """Memory-bounded, thread-safe in-memory sliding-window rate limiter for homelab use."""

    def __init__(self, window_seconds: int = 60, max_keys: int = 10_000) -> None:
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._lock = threading.Lock()
        self._buckets: dict[tuple[str, str], deque[float]] = defaultdict(deque)

    def _evict_stale(self, cutoff: float) -> None:
        stale_keys = [
            key
            for key, entries in self._buckets.items()
            if not entries or entries[-1] <= cutoff
        ]
        for key in stale_keys:
            del self._buckets[key]
        # Hard ceiling against distributed IP-flood memory exhaustion.
        while len(self._buckets) >= self.max_keys:
            oldest_key = next(iter(self._buckets))
            del self._buckets[oldest_key]

    def check(self, bucket: str, key: str, limit: int) -> tuple[bool, int]:
        """Return (allowed, retry_after_seconds)."""
        now = time.monotonic()
        cutoff = now - self.window_seconds
        bucket_key = (bucket, key)

        with self._lock:
            if bucket_key not in self._buckets and len(self._buckets) >= self.max_keys:
                self._evict_stale(cutoff)

            entries = self._buckets[bucket_key]
            while entries and entries[0] <= cutoff:
                entries.popleft()

            if len(entries) >= limit:
                retry_after = max(1, int(self.window_seconds - (now - entries[0])) + 1)
                return False, retry_after

            entries.append(now)
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


__all__ = [
    "MAX_API_BODY_BYTES",
    "SecurityHeadersMiddleware",
    "SlidingWindowRateLimiter",
]
