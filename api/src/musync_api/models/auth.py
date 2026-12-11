from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

UserRole = Literal["admin", "member"]


class UserInfo(BaseModel):
    id: int
    username: str
    display_name: str
    role: UserRole
    folder_name: str
    totp_enabled: bool
    is_active: bool
    created_at: str


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=1, max_length=256)


class LoginResponse(BaseModel):
    status: Literal["authenticated", "totp_required", "totp_setup_required"]
    challenge_token: str | None = None
    user: UserInfo | None = None


class TotpSetupRequest(BaseModel):
    challenge_token: str = Field(..., min_length=16, max_length=512)


class TotpSetupResponse(BaseModel):
    otpauth_uri: str
    secret: str
    qr_svg_data_uri: str
    issuer: str
    account_name: str


class TotpConfirmRequest(BaseModel):
    challenge_token: str = Field(..., min_length=16, max_length=512)
    code: str = Field(..., min_length=6, max_length=12)


class TotpConfirmResponse(BaseModel):
    user: UserInfo
    recovery_codes: list[str]


class TotpVerifyRequest(BaseModel):
    challenge_token: str = Field(..., min_length=16, max_length=512)
    code: str = Field(..., min_length=6, max_length=32)


class InviteClaimRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)
    password: str = Field(..., min_length=10, max_length=256)
    display_name: str | None = Field(default=None, max_length=100)


class InviteClaimResponse(BaseModel):
    status: Literal["totp_setup_required"] = "totp_setup_required"
    challenge_token: str
    username: str


class AdminCreateInviteRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=32, pattern=r"^[a-z0-9][a-z0-9_-]{1,31}$")
    display_name: str | None = Field(default=None, max_length=100)
    folder_name: str | None = Field(
        default=None, min_length=1, max_length=64, pattern=r"^[a-z0-9][a-z0-9_-]{0,63}$"
    )
    role: UserRole = "member"


class InviteInfo(BaseModel):
    id: int
    username: str
    display_name: str
    folder_name: str
    role: UserRole
    expires_at: str
    created_at: str
    token: str | None = None


class AuthStatusResponse(BaseModel):
    authenticated: bool
    user: UserInfo | None = None


__all__ = [
    "AdminCreateInviteRequest",
    "AuthStatusResponse",
    "InviteClaimRequest",
    "InviteClaimResponse",
    "InviteInfo",
    "LoginRequest",
    "LoginResponse",
    "TotpConfirmRequest",
    "TotpConfirmResponse",
    "TotpSetupRequest",
    "TotpSetupResponse",
    "TotpVerifyRequest",
    "UserInfo",
    "UserRole",
]
