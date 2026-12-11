from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response

from musync_api import configs, models, services
from musync_api.api import dependencies

router = APIRouter()


def _set_session_cookie(
    response: Response,
    session_token: str,
    config: configs.MuSyncConfig,
) -> None:
    response.set_cookie(
        key=config.auth.cookie_name,
        value=session_token,
        max_age=config.auth.session_ttl_hours * 3600,
        path="/",
        httponly=True,
        secure=config.auth.cookie_secure,
        samesite=config.auth.cookie_samesite,
    )


def _clear_session_cookie(response: Response, config: configs.MuSyncConfig) -> None:
    response.delete_cookie(
        key=config.auth.cookie_name,
        path="/",
        httponly=True,
        secure=config.auth.cookie_secure,
        samesite=config.auth.cookie_samesite,
    )


@router.get("/me", response_model=models.AuthStatusResponse)
def get_auth_status(
    request: Request,
    config: configs.MuSyncConfig = Depends(dependencies.get_config),
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> models.AuthStatusResponse:
    """Return current session status without raising 401 when unauthenticated."""
    token = request.cookies.get(config.auth.cookie_name)
    user = auth_service.validate_session(token)
    return models.AuthStatusResponse(authenticated=user is not None, user=user)


@router.post(
    "/login",
    response_model=models.LoginResponse,
    dependencies=[Depends(dependencies.rate_limit("auth"))],
)
def login(
    payload: models.LoginRequest,
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> models.LoginResponse:
    """Step 1: verify family member credentials and issue a mandatory 2FA challenge."""
    return auth_service.login_password(payload.username, payload.password)


@router.post(
    "/2fa/setup",
    response_model=models.TotpSetupResponse,
    dependencies=[Depends(dependencies.rate_limit("auth"))],
)
def begin_totp_setup(
    payload: models.TotpSetupRequest,
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> models.TotpSetupResponse:
    """Generate TOTP secret and scannable SVG QR code for initial authenticator setup."""
    return auth_service.begin_totp_setup(payload.challenge_token)


@router.post(
    "/2fa/confirm",
    response_model=models.TotpConfirmResponse,
    dependencies=[Depends(dependencies.rate_limit("auth"))],
)
def confirm_totp_setup(
    payload: models.TotpConfirmRequest,
    request: Request,
    response: Response,
    config: configs.MuSyncConfig = Depends(dependencies.get_config),
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> models.TotpConfirmResponse:
    """Confirm first 6-digit TOTP code, activate 2FA, return backup codes, and start session."""
    result, session_token = auth_service.confirm_totp_setup(
        payload.challenge_token,
        payload.code,
        ip_address=dependencies.get_client_ip(request, config),
        user_agent=request.headers.get("user-agent"),
    )
    _set_session_cookie(response, session_token, config)
    return result


@router.post(
    "/2fa/verify",
    response_model=models.AuthStatusResponse,
    dependencies=[Depends(dependencies.rate_limit("auth"))],
)
def verify_totp_login(
    payload: models.TotpVerifyRequest,
    request: Request,
    response: Response,
    config: configs.MuSyncConfig = Depends(dependencies.get_config),
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> models.AuthStatusResponse:
    """Step 2: verify 6-digit TOTP code (or one-time recovery code) and start session."""
    user, session_token = auth_service.verify_totp_login(
        payload.challenge_token,
        payload.code,
        ip_address=dependencies.get_client_ip(request, config),
        user_agent=request.headers.get("user-agent"),
    )
    _set_session_cookie(response, session_token, config)
    return models.AuthStatusResponse(authenticated=True, user=user)


@router.post(
    "/invite/claim",
    response_model=models.InviteClaimResponse,
    dependencies=[Depends(dependencies.rate_limit("auth"))],
)
def claim_invite(
    payload: models.InviteClaimRequest,
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> models.InviteClaimResponse:
    """Claim an admin-issued family invite token, set password, and proceed to 2FA QR setup."""
    return auth_service.claim_invite(
        token=payload.token,
        password=payload.password,
        display_name=payload.display_name,
    )


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    config: configs.MuSyncConfig = Depends(dependencies.get_config),
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> dict[str, bool]:
    """Revoke the current session token and clear the session cookie."""
    token = request.cookies.get(config.auth.cookie_name)
    auth_service.revoke_session(token)
    _clear_session_cookie(response, config)
    return {"ok": True}


@router.post("/logout-all")
def logout_all_devices(
    response: Response,
    current_user: models.UserInfo = Depends(dependencies.get_current_user),
    config: configs.MuSyncConfig = Depends(dependencies.get_config),
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> dict[str, bool]:
    """Revoke every active session for the authenticated user."""
    auth_service.revoke_all_user_sessions(current_user.id)
    _clear_session_cookie(response, config)
    return {"ok": True}


__all__ = ["router"]
