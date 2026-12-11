from __future__ import annotations

from fastapi import APIRouter, Depends

from musync_api import models, services
from musync_api.api import dependencies

router = APIRouter(
    dependencies=[
        Depends(dependencies.require_admin),
        Depends(dependencies.rate_limit("api")),
    ]
)


@router.get("/users", response_model=list[models.UserInfo])
def list_users(
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> list[models.UserInfo]:
    """List all registered family member accounts."""
    return auth_service.list_users()


@router.get("/invites", response_model=list[models.InviteInfo])
def list_invites(
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> list[models.InviteInfo]:
    """List active, unclaimed family invites."""
    return auth_service.list_active_invites()


@router.post("/invites", response_model=models.InviteInfo)
def create_invite(
    payload: models.AdminCreateInviteRequest,
    admin_user: models.UserInfo = Depends(dependencies.require_admin),
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> models.InviteInfo:
    """Create a one-time invite token for a new family member."""
    return auth_service.create_invite(
        username=payload.username,
        display_name=payload.display_name,
        folder_name=payload.folder_name,
        role=payload.role,
        created_by_user_id=admin_user.id,
    )


@router.post("/users/{username}/reset-2fa")
def reset_user_totp(
    username: str,
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> dict[str, bool]:
    """Reset a family member's TOTP 2FA and revoke their active sessions."""
    auth_service.reset_user_totp(username)
    return {"ok": True}


@router.post("/users/{username}/active", response_model=models.UserInfo)
def set_user_active(
    username: str,
    active: bool,
    admin_user: models.UserInfo = Depends(dependencies.require_admin),
    auth_service: services.AuthService = Depends(dependencies.get_auth_service),
) -> models.UserInfo:
    """Enable or disable a family member account (cannot disable yourself)."""
    if username.strip().lower() == admin_user.username and not active:
        from musync_api import exceptions

        raise exceptions.ValidationException("You cannot disable your own admin account.")
    return auth_service.set_user_active(username, active=active)


__all__ = ["router"]
