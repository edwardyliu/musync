from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from musync_api import api, configs, exceptions, utils
from musync_api.api import dependencies
from musync_api.api.middleware import SecurityHeadersMiddleware

logger = logging.getLogger("musync_api.server")


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    """Initialize SQLite schema, bootstrap Navidrome admin on first boot, and prune expired tokens."""
    auth_service = dependencies.get_auth_service()
    auth_service.bootstrap_admin_if_configured()
    auth_service.cleanup_expired()

    config = dependencies.get_config()
    if config.env == "production":
        dependencies.get_navidrome_service().bootstrap_admin_if_needed()
    yield


def create_app() -> FastAPI:
    version = utils.get_package_version()
    config = configs.get_config()

    fastapi_app = FastAPI(
        title="MuSync API",
        description="Self-hosted family music & podcast downloader with Navidrome integration",
        version=version,
        lifespan=_lifespan,
        docs_url="/docs" if config.api.docs_enabled else None,
        redoc_url="/redoc" if config.api.docs_enabled else None,
        openapi_url="/openapi.json" if config.api.docs_enabled else None,
        swagger_ui_parameters={"syntaxHighlight": {"theme": "obsidian"}},
    )

    # Defensive HTTP headers, 1MB payload cap, and CSRF Origin verification
    fastapi_app.add_middleware(
        SecurityHeadersMiddleware,
        allowed_origins=config.api.cors_origins,
        trust_forwarded_host=config.api.trust_proxy_headers,
    )

    # Explicit CORS allowlist (never '*' when allow_credentials=True)
    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=config.api.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Accept"],
    )

    # Map domain exceptions cleanly without leaking raw internal stack traces
    @fastapi_app.exception_handler(exceptions.ValidationException)
    async def _handle_validation(_request: Request, exc: exceptions.ValidationException):
        return JSONResponse(status_code=400, content={"detail": str(exc)})

    @fastapi_app.exception_handler(exceptions.AuthenticationError)
    async def _handle_auth(_request: Request, exc: exceptions.AuthenticationError):
        return JSONResponse(status_code=401, content={"detail": str(exc)})

    @fastapi_app.exception_handler(exceptions.AuthorizationError)
    async def _handle_authz(_request: Request, exc: exceptions.AuthorizationError):
        return JSONResponse(status_code=403, content={"detail": str(exc)})

    @fastapi_app.exception_handler(exceptions.CatalogNotFoundError)
    async def _handle_not_found(_request: Request, exc: exceptions.CatalogNotFoundError):
        return JSONResponse(status_code=404, content={"detail": str(exc)})

    @fastapi_app.exception_handler(exceptions.RateLimitError)
    async def _handle_rate_limit(_request: Request, exc: exceptions.RateLimitError):
        return JSONResponse(status_code=429, content={"detail": str(exc)})

    @fastapi_app.exception_handler(exceptions.MuSyncException)
    async def _handle_domain(_request: Request, exc: exceptions.MuSyncException):
        return JSONResponse(status_code=502, content={"detail": str(exc)})

    @fastapi_app.exception_handler(Exception)
    async def _handle_unexpected(request: Request, exc: Exception):
        logger.exception("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
        return JSONResponse(
            status_code=500,
            content={"detail": "An unexpected internal server error occurred."},
        )

    # Register routers
    fastapi_app.include_router(api.routes.auth.router, prefix="/auth", tags=["Auth"])
    fastapi_app.include_router(api.routes.admin.router, prefix="/admin", tags=["Admin"])
    fastapi_app.include_router(api.routes.search.router, prefix="/search", tags=["Search"])
    fastapi_app.include_router(api.routes.catalog.router, prefix="/catalog", tags=["Catalog"])
    fastapi_app.include_router(api.routes.download.router, prefix="/download", tags=["Download"])
    fastapi_app.include_router(api.routes.scan.router, prefix="/scan", tags=["Scan"])

    @fastapi_app.get("/", tags=["System"])
    def root() -> dict[str, str]:
        return {"message": f"Welcome to MuSync API version {version}"}

    @fastapi_app.get("/health", tags=["System"])
    def health() -> dict[str, str]:
        return {"status": "ok", "version": version}

    return fastapi_app


app = create_app()


def main() -> None:
    from musync_api.cli import main as cli_main

    cli_main()


if __name__ == "__main__":
    main()
