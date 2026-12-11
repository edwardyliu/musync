from __future__ import annotations

import base64
import hashlib
import io
import logging
import re
import secrets
import time
from datetime import datetime, timedelta
from typing import Any

import pyotp
import segno
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from cryptography.fernet import Fernet, InvalidToken

from musync_api import configs, exceptions, models
from musync_api.db import MuSyncDatabase, utc_now, utc_now_iso

USERNAME_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]{1,31}$")
FOLDER_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
MAX_FAILED_LOGINS = 5
MAX_CHALLENGE_ATTEMPTS = 5
LOCKOUT_MINUTES = 15
RECOVERY_CODE_COUNT = 8


def _sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _derive_fernet_key(secret_key: str) -> bytes:
    """Derive a deterministic 32-byte URL-safe base64 Fernet key from MUSYNC_SECRET_KEY."""
    digest = hashlib.sha256(f"musync-totp-key:{secret_key}".encode()).digest()
    return base64.urlsafe_b64encode(digest)


def _format_user(row: dict[str, Any]) -> models.UserInfo:
    return models.UserInfo(
        id=int(row["id"]),
        username=str(row["username"]),
        display_name=str(row["display_name"]),
        role=row["role"],
        folder_name=str(row["folder_name"]),
        totp_enabled=bool(row["totp_enabled"]),
        is_active=bool(row["is_active"]),
        created_at=str(row["created_at"]),
    )


def _generate_recovery_codes(count: int = RECOVERY_CODE_COUNT) -> list[str]:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # Unambiguous Crockford-like chars
    codes: list[str] = []
    for _ in range(count):
        left = "".join(secrets.choice(alphabet) for _ in range(4))
        right = "".join(secrets.choice(alphabet) for _ in range(4))
        codes.append(f"{left}-{right}")
    return codes


def _normalize_code(code: str) -> str:
    return re.sub(r"[\s-]+", "", (code or "").strip()).upper()


class AuthService:
    """Family-only authentication with Argon2id passwords, mandatory TOTP 2FA, and opaque sessions."""

    def __init__(self, config: configs.MuSyncConfig, db: MuSyncDatabase) -> None:
        self.logger = logging.getLogger("AuthService")
        self._config = config.auth
        self._shared_folder = config.navidrome.shared_folder.strip().lower()
        self.db = db
        self._hasher = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=4)
        self._fernet = Fernet(_derive_fernet_key(self._config.secret_key))
        # Precomputed dummy hash to equalize timing when a username does not exist.
        self._dummy_hash = self._hasher.hash("musync-timing-equalizer-placeholder")

    def _encrypt_secret(self, plaintext: str) -> str:
        return self._fernet.encrypt(plaintext.encode("utf-8")).decode("ascii")

    def _decrypt_secret(self, ciphertext: str) -> str:
        try:
            return self._fernet.decrypt(ciphertext.encode("ascii")).decode("utf-8")
        except InvalidToken as exc:
            self.logger.error("Failed to decrypt TOTP secret (check MUSYNC_SECRET_KEY).")
            raise exceptions.AuthenticationError(
                "Unable to verify 2FA secret. Contact your administrator to reset 2FA."
            ) from exc

    def _validate_username_and_folder(
        self, username: str, folder_name: str | None
    ) -> tuple[str, str]:
        clean_user = (username or "").strip().lower()
        if not USERNAME_PATTERN.match(clean_user):
            raise exceptions.ValidationException(
                "Username must be 2-32 lowercase letters, digits, underscores, or hyphens."
            )
        clean_folder = (folder_name or clean_user).strip().lower()
        if not FOLDER_PATTERN.match(clean_folder):
            raise exceptions.ValidationException(
                "Folder name must be 1-64 lowercase letters, digits, underscores, or hyphens."
            )
        if clean_folder == self._shared_folder:
            raise exceptions.ValidationException(
                f"Folder name '{clean_folder}' is reserved for the shared family library."
            )
        return clean_user, clean_folder

    def _validate_password_policy(self, password: str) -> None:
        if not password or len(password) < 10:
            raise exceptions.ValidationException(
                "Password must be at least 10 characters long."
            )
        if len(password) > 256:
            raise exceptions.ValidationException("Password is too long.")

    def bootstrap_admin_if_configured(self) -> models.UserInfo | None:
        """Auto-create the first admin user on an empty database when env vars are provided."""
        if self.db.count_users() > 0:
            return None
        username = self._config.bootstrap_admin_username
        password = self._config.bootstrap_admin_password
        if not username or not password:
            return None

        self.logger.info("Bootstrapping initial admin user '%s' from environment.", username)
        return self.create_user(
            username=username,
            password=password,
            role="admin",
            display_name=username.capitalize(),
        )

    def create_user(
        self,
        username: str,
        password: str,
        *,
        role: models.UserRole = "member",
        display_name: str | None = None,
        folder_name: str | None = None,
    ) -> models.UserInfo:
        """Create a family member account (admin/CLI only; public registration is disabled)."""
        clean_user, clean_folder = self._validate_username_and_folder(username, folder_name)
        self._validate_password_policy(password)
        clean_display = (display_name or clean_user).strip()[:100] or clean_user

        existing = self.db.fetch_one(
            "SELECT id FROM users WHERE username = ? OR folder_name = ?",
            (clean_user, clean_folder),
        )
        if existing:
            raise exceptions.ValidationException(
                f"Username '{clean_user}' or folder '{clean_folder}' already exists."
            )

        now = utc_now_iso()
        password_hash = self._hasher.hash(password)
        user_id = self.db.execute(
            """
            INSERT INTO users (
                username, display_name, password_hash, role, folder_name,
                totp_enabled, is_active, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)
            """,
            (clean_user, clean_display, password_hash, role, clean_folder, now, now),
        )
        row = self.db.fetch_one("SELECT * FROM users WHERE id = ?", (user_id,))
        assert row is not None
        return _format_user(row)

    def create_invite(
        self,
        *,
        username: str,
        display_name: str | None = None,
        folder_name: str | None = None,
        role: models.UserRole = "member",
        created_by_user_id: int | None = None,
    ) -> models.InviteInfo:
        """Generate a single-use, time-limited invite token for a new family member."""
        clean_user, clean_folder = self._validate_username_and_folder(username, folder_name)
        clean_display = (display_name or clean_user).strip()[:100] or clean_user

        existing_user = self.db.fetch_one(
            "SELECT id FROM users WHERE username = ? OR folder_name = ?",
            (clean_user, clean_folder),
        )
        if existing_user:
            raise exceptions.ValidationException(
                f"Username '{clean_user}' or folder '{clean_folder}' is already registered."
            )

        now_dt = utc_now()
        expires_at = (now_dt + timedelta(hours=self._config.invite_ttl_hours)).isoformat()
        raw_token = secrets.token_urlsafe(32)
        token_hash = _sha256_hex(raw_token)

        # Invalidate any older unclaimed invite for the same username.
        with self.db.transaction() as conn:
            conn.execute(
                "DELETE FROM invites WHERE username = ? AND claimed_at IS NULL",
                (clean_user,),
            )
            cursor = conn.execute(
                """
                INSERT INTO invites (
                    token_hash, username, display_name, folder_name, role,
                    created_by_user_id, expires_at, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    token_hash,
                    clean_user,
                    clean_display,
                    clean_folder,
                    role,
                    created_by_user_id,
                    expires_at,
                    now_dt.isoformat(),
                ),
            )
            invite_id = int(cursor.lastrowid or 0)

        return models.InviteInfo(
            id=invite_id,
            username=clean_user,
            display_name=clean_display,
            folder_name=clean_folder,
            role=role,
            expires_at=expires_at,
            created_at=now_dt.isoformat(),
            token=raw_token,
        )

    def claim_invite(
        self, token: str, password: str, display_name: str | None = None
    ) -> models.InviteClaimResponse:
        """Claim a family invite token, set password, and return a TOTP setup challenge."""
        self._validate_password_policy(password)
        token_hash = _sha256_hex((token or "").strip())
        invite = self.db.fetch_one(
            "SELECT * FROM invites WHERE token_hash = ? AND claimed_at IS NULL",
            (token_hash,),
        )
        if not invite:
            raise exceptions.AuthenticationError("Invalid or already used invite token.")

        if datetime.fromisoformat(invite["expires_at"]) < utc_now():
            raise exceptions.AuthenticationError("This invite token has expired.")

        user = self.create_user(
            username=invite["username"],
            password=password,
            role=invite["role"],
            display_name=display_name or invite["display_name"],
            folder_name=invite["folder_name"],
        )
        self.db.execute(
            "UPDATE invites SET claimed_at = ? WHERE id = ?",
            (utc_now_iso(), invite["id"]),
        )

        challenge_token = self._create_challenge(user.id, purpose="totp_setup")
        return models.InviteClaimResponse(
            challenge_token=challenge_token,
            username=user.username,
        )

    def list_users(self) -> list[models.UserInfo]:
        rows = self.db.fetch_all("SELECT * FROM users ORDER BY id ASC")
        return [_format_user(row) for row in rows]

    def list_active_invites(self) -> list[models.InviteInfo]:
        now_iso = utc_now_iso()
        rows = self.db.fetch_all(
            """
            SELECT id, username, display_name, folder_name, role, expires_at, created_at
            FROM invites
            WHERE claimed_at IS NULL AND expires_at > ?
            ORDER BY id DESC
            """,
            (now_iso,),
        )
        return [models.InviteInfo(**row, token=None) for row in rows]

    def reset_user_totp(self, username: str) -> None:
        """Reset a family member's 2FA and revoke all sessions so they must re-enroll."""
        clean_user = username.strip().lower()
        row = self.db.fetch_one("SELECT id FROM users WHERE username = ?", (clean_user,))
        if not row:
            raise exceptions.ValidationException(f"User '{clean_user}' not found.")
        user_id = int(row["id"])
        with self.db.transaction() as conn:
            conn.execute(
                """
                UPDATE users
                SET totp_secret_enc = NULL, totp_enabled = 0, last_totp_step = 0, updated_at = ?
                WHERE id = ?
                """,
                (utc_now_iso(), user_id),
            )
            conn.execute("DELETE FROM recovery_codes WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
            conn.execute("DELETE FROM auth_challenges WHERE user_id = ?", (user_id,))

    def get_or_create_user_totp_provisioning(
        self,
        username: str,
        *,
        rotate: bool = False,
        activate: bool = False,
    ) -> tuple[str, str, list[str]]:
        """Return (secret, otpauth_uri, recovery_codes) for CLI QR onboarding.

        When rotate=True or no secret exists yet, generates and stores an encrypted TOTP secret.
        When activate=True, immediately enables 2FA and generates 8 backup recovery codes.
        """
        clean_user = username.strip().lower()
        row = self.db.fetch_one("SELECT * FROM users WHERE username = ?", (clean_user,))
        if not row:
            raise exceptions.ValidationException(f"User '{clean_user}' not found.")
        user_id = int(row["id"])

        if rotate or not row.get("totp_secret_enc"):
            secret = pyotp.random_base32()
            encrypted = self._encrypt_secret(secret)
        else:
            secret = self._decrypt_secret(row["totp_secret_enc"])
            encrypted = row["totp_secret_enc"]

        recovery_codes: list[str] = []
        now_iso = utc_now_iso()

        with self.db.transaction() as conn:
            if activate:
                recovery_codes = _generate_recovery_codes()
                conn.execute(
                    """
                    UPDATE users
                    SET totp_secret_enc = ?, totp_enabled = 1, last_totp_step = 0, updated_at = ?
                    WHERE id = ?
                    """,
                    (encrypted, now_iso, user_id),
                )
                conn.execute("DELETE FROM recovery_codes WHERE user_id = ?", (user_id,))
                for code in recovery_codes:
                    conn.execute(
                        "INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)",
                        (user_id, _sha256_hex(_normalize_code(code))),
                    )
            else:
                conn.execute(
                    """
                    UPDATE users
                    SET totp_secret_enc = ?, totp_enabled = ?, last_totp_step = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        encrypted,
                        0 if rotate else int(row["totp_enabled"]),
                        0 if rotate else int(row["last_totp_step"] or 0),
                        now_iso,
                        user_id,
                    ),
                )
            if rotate:
                conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
                conn.execute("DELETE FROM auth_challenges WHERE user_id = ?", (user_id,))

        otpauth_uri = pyotp.TOTP(secret).provisioning_uri(
            name=clean_user,
            issuer_name=self._config.totp_issuer,
        )
        return secret, otpauth_uri, recovery_codes

    def confirm_cli_totp_enrollment(self, username: str, code: str) -> list[str]:
        """Verify a 6-digit TOTP code entered in the CLI, activate 2FA, and return recovery codes."""
        clean_user = username.strip().lower()
        row = self.db.fetch_one("SELECT * FROM users WHERE username = ?", (clean_user,))
        if not row or not row.get("totp_secret_enc"):
            raise exceptions.ValidationException(
                f"No pending TOTP secret found for user '{clean_user}'."
            )

        secret = self._decrypt_secret(row["totp_secret_enc"])
        matched_step = self._verify_totp_with_step(secret, code, last_used_step=0)
        if matched_step is None:
            raise exceptions.AuthenticationError(
                "Invalid 6-digit authenticator code. Check your device clock and try again."
            )

        user_id = int(row["id"])
        recovery_codes = _generate_recovery_codes()
        now_iso = utc_now_iso()
        with self.db.transaction() as conn:
            conn.execute(
                """
                UPDATE users
                SET totp_enabled = 1, last_totp_step = ?, updated_at = ?
                WHERE id = ?
                """,
                (matched_step, now_iso, user_id),
            )
            conn.execute("DELETE FROM recovery_codes WHERE user_id = ?", (user_id,))
            for recovery_code in recovery_codes:
                conn.execute(
                    "INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)",
                    (user_id, _sha256_hex(_normalize_code(recovery_code))),
                )
        return recovery_codes

    def set_user_active(self, username: str, active: bool) -> models.UserInfo:
        clean_user = username.strip().lower()
        row = self.db.fetch_one("SELECT id FROM users WHERE username = ?", (clean_user,))
        if not row:
            raise exceptions.ValidationException(f"User '{clean_user}' not found.")
        user_id = int(row["id"])
        with self.db.transaction() as conn:
            conn.execute(
                "UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?",
                (1 if active else 0, utc_now_iso(), user_id),
            )
            if not active:
                conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
                conn.execute("DELETE FROM auth_challenges WHERE user_id = ?", (user_id,))
        updated = self.db.fetch_one("SELECT * FROM users WHERE id = ?", (user_id,))
        assert updated is not None
        return _format_user(updated)

    def delete_user(self, username: str) -> None:
        clean_user = username.strip().lower()
        row = self.db.fetch_one("SELECT id FROM users WHERE username = ?", (clean_user,))
        if not row:
            raise exceptions.ValidationException(f"User '{clean_user}' not found.")
        self.db.execute("DELETE FROM users WHERE id = ?", (int(row["id"]),))

    def _create_challenge(self, user_id: int, purpose: str) -> str:
        raw_token = secrets.token_urlsafe(32)
        now_dt = utc_now()
        expires_at = (now_dt + timedelta(seconds=self._config.challenge_ttl_seconds)).isoformat()
        self.db.execute(
            """
            INSERT INTO auth_challenges (token_hash, user_id, purpose, expires_at, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (_sha256_hex(raw_token), user_id, purpose, expires_at, now_dt.isoformat()),
        )
        return raw_token

    def _get_valid_challenge(self, raw_token: str, expected_purpose: str) -> dict[str, Any]:
        token_hash = _sha256_hex((raw_token or "").strip())
        challenge = self.db.fetch_one(
            "SELECT * FROM auth_challenges WHERE token_hash = ? AND purpose = ?",
            (token_hash, expected_purpose),
        )
        if not challenge:
            raise exceptions.AuthenticationError("2FA session expired. Please sign in again.")
        if datetime.fromisoformat(challenge["expires_at"]) < utc_now():
            self.db.execute("DELETE FROM auth_challenges WHERE token_hash = ?", (token_hash,))
            raise exceptions.AuthenticationError("2FA session expired. Please sign in again.")
        return challenge

    def _create_session(
        self,
        user_id: int,
        *,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> str:
        raw_token = secrets.token_urlsafe(32)
        now_dt = utc_now()
        expires_at = (now_dt + timedelta(hours=self._config.session_ttl_hours)).isoformat()
        self.db.execute(
            """
            INSERT INTO sessions (
                token_hash, user_id, created_at, last_seen_at, expires_at, user_agent, ip_address
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                _sha256_hex(raw_token),
                user_id,
                now_dt.isoformat(),
                now_dt.isoformat(),
                expires_at,
                (user_agent or "")[:255] or None,
                (ip_address or "")[:64] or None,
            ),
        )
        return raw_token

    def login_password(self, username: str, password: str) -> models.LoginResponse:
        """Step 1 of login: verify Argon2id password and return a mandatory 2FA challenge."""
        clean_user = (username or "").strip().lower()
        user = self.db.fetch_one("SELECT * FROM users WHERE username = ?", (clean_user,))

        if not user:
            # Equalize timing for unknown usernames.
            try:
                self._hasher.verify(self._dummy_hash, password)
            except (VerifyMismatchError, InvalidHashError):
                pass
            raise exceptions.AuthenticationError("Invalid username or password.") from None

        if not user["is_active"]:
            raise exceptions.AuthenticationError("Account is disabled. Contact your administrator.")

        locked_until = user.get("locked_until")
        if locked_until and datetime.fromisoformat(locked_until) > utc_now():
            raise exceptions.RateLimitError(
                "Account temporarily locked due to repeated failed attempts. Try again later."
            )

        try:
            self._hasher.verify(user["password_hash"], password)
        except (VerifyMismatchError, InvalidHashError):
            attempts = int(user["failed_login_attempts"] or 0) + 1
            lock_str = (
                (utc_now() + timedelta(minutes=LOCKOUT_MINUTES)).isoformat()
                if attempts >= MAX_FAILED_LOGINS
                else None
            )
            self.db.execute(
                """
                UPDATE users
                SET failed_login_attempts = ?, locked_until = ?, updated_at = ?
                WHERE id = ?
                """,
                (attempts, lock_str, utc_now_iso(), user["id"]),
            )
            raise exceptions.AuthenticationError("Invalid username or password.") from None

        # Rehash transparently if Argon2 parameters were upgraded.
        new_hash = (
            self._hasher.hash(password)
            if self._hasher.check_needs_rehash(user["password_hash"])
            else user["password_hash"]
        )
        self.db.execute(
            """
            UPDATE users
            SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ?
            WHERE id = ?
            """,
            (new_hash, utc_now_iso(), user["id"]),
        )

        # Mandatory TOTP 2FA for every account.
        if not user["totp_enabled"]:
            challenge_token = self._create_challenge(int(user["id"]), purpose="totp_setup")
            return models.LoginResponse(
                status="totp_setup_required",
                challenge_token=challenge_token,
            )

        challenge_token = self._create_challenge(int(user["id"]), purpose="totp_verify")
        return models.LoginResponse(
            status="totp_required",
            challenge_token=challenge_token,
        )

    def begin_totp_setup(self, challenge_token: str) -> models.TotpSetupResponse:
        """Generate (or return pending) TOTP secret + scannable SVG QR code for initial setup."""
        challenge = self._get_valid_challenge(challenge_token, expected_purpose="totp_setup")
        user = self.db.fetch_one("SELECT * FROM users WHERE id = ?", (challenge["user_id"],))
        if not user or not user["is_active"]:
            raise exceptions.AuthenticationError("Account not available.")

        if challenge.get("pending_totp_secret_enc"):
            secret = self._decrypt_secret(challenge["pending_totp_secret_enc"])
        elif user.get("totp_secret_enc"):
            # Reuse secret pre-provisioned by CLI if user hasn't confirmed yet.
            secret = self._decrypt_secret(user["totp_secret_enc"])
            self.db.execute(
                "UPDATE auth_challenges SET pending_totp_secret_enc = ? WHERE token_hash = ?",
                (user["totp_secret_enc"], challenge["token_hash"]),
            )
        else:
            secret = pyotp.random_base32()
            encrypted = self._encrypt_secret(secret)
            self.db.execute(
                "UPDATE auth_challenges SET pending_totp_secret_enc = ? WHERE token_hash = ?",
                (encrypted, challenge["token_hash"]),
            )

        totp = pyotp.TOTP(secret)
        otpauth_uri = totp.provisioning_uri(
            name=user["username"],
            issuer_name=self._config.totp_issuer,
        )

        # Render a lightweight inline SVG QR code (no Pillow/native binary dependencies).
        qr = segno.make(otpauth_uri, error="m")
        svg_buffer = io.BytesIO()
        qr.save(svg_buffer, kind="svg", scale=6, border=2, xmldecl=False)
        svg_b64 = base64.b64encode(svg_buffer.getvalue()).decode("ascii")

        return models.TotpSetupResponse(
            otpauth_uri=otpauth_uri,
            secret=secret,
            qr_svg_data_uri=f"data:image/svg+xml;base64,{svg_b64}",
            issuer=self._config.totp_issuer,
            account_name=user["username"],
        )

    def _verify_totp_with_step(
        self, secret: str, raw_code: str, last_used_step: int
    ) -> int | None:
        """Verify 6-digit RFC 6238 TOTP code with +/-1 step drift and replay prevention."""
        clean_code = _normalize_code(raw_code)
        if not clean_code.isdigit() or len(clean_code) != 6:
            return None

        totp = pyotp.TOTP(secret)
        current_step = int(time.time() // totp.interval)
        for offset in (-1, 0, 1):
            candidate_step = current_step + offset
            if candidate_step <= last_used_step:
                continue
            expected = totp.at(candidate_step * totp.interval)
            if secrets.compare_digest(expected, clean_code):
                return candidate_step
        return None

    def confirm_totp_setup(
        self,
        challenge_token: str,
        code: str,
        *,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> tuple[models.TotpConfirmResponse, str]:
        """Confirm initial TOTP QR scan, persist encrypted secret, issue recovery codes + session."""
        challenge = self._get_valid_challenge(challenge_token, expected_purpose="totp_setup")
        if not challenge.get("pending_totp_secret_enc"):
            raise exceptions.ValidationException("TOTP setup has not been initialized yet.")

        secret = self._decrypt_secret(challenge["pending_totp_secret_enc"])
        matched_step = self._verify_totp_with_step(secret, code, last_used_step=0)
        if matched_step is None:
            raise exceptions.AuthenticationError(
                "Invalid authenticator code. Check your device clock and try again."
            )

        user_id = int(challenge["user_id"])
        recovery_codes = _generate_recovery_codes()
        now_iso = utc_now_iso()

        with self.db.transaction() as conn:
            conn.execute(
                """
                UPDATE users
                SET totp_secret_enc = ?, totp_enabled = 1, last_totp_step = ?, updated_at = ?
                WHERE id = ?
                """,
                (challenge["pending_totp_secret_enc"], matched_step, now_iso, user_id),
            )
            conn.execute("DELETE FROM recovery_codes WHERE user_id = ?", (user_id,))
            for recovery_code in recovery_codes:
                conn.execute(
                    "INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)",
                    (user_id, _sha256_hex(_normalize_code(recovery_code))),
                )
            conn.execute(
                "DELETE FROM auth_challenges WHERE token_hash = ?",
                (challenge["token_hash"],),
            )

        session_token = self._create_session(
            user_id, ip_address=ip_address, user_agent=user_agent
        )
        user_row = self.db.fetch_one("SELECT * FROM users WHERE id = ?", (user_id,))
        assert user_row is not None
        return (
            models.TotpConfirmResponse(
                user=_format_user(user_row),
                recovery_codes=recovery_codes,
            ),
            session_token,
        )

    def verify_totp_login(
        self,
        challenge_token: str,
        code: str,
        *,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> tuple[models.UserInfo, str]:
        """Step 2 of login: verify TOTP code (or one-time recovery code) and issue session."""
        challenge = self._get_valid_challenge(challenge_token, expected_purpose="totp_verify")
        user = self.db.fetch_one("SELECT * FROM users WHERE id = ?", (challenge["user_id"],))
        if not user or not user["is_active"] or not user["totp_enabled"] or not user["totp_secret_enc"]:
            raise exceptions.AuthenticationError("2FA verification unavailable.")

        secret = self._decrypt_secret(user["totp_secret_enc"])
        matched_step = self._verify_totp_with_step(
            secret, code, last_used_step=int(user["last_totp_step"] or 0)
        )

        verified = False
        if matched_step is not None:
            verified = True
            self.db.execute(
                "UPDATE users SET last_totp_step = ?, updated_at = ? WHERE id = ?",
                (matched_step, utc_now_iso(), user["id"]),
            )
        else:
            # Fallback: check single-use backup recovery code.
            normalized = _normalize_code(code)
            if len(normalized) == 8:
                code_hash = _sha256_hex(normalized)
                rec = self.db.fetch_one(
                    """
                    SELECT id FROM recovery_codes
                    WHERE user_id = ? AND code_hash = ? AND used_at IS NULL
                    """,
                    (user["id"], code_hash),
                )
                if rec:
                    verified = True
                    self.db.execute(
                        "UPDATE recovery_codes SET used_at = ? WHERE id = ?",
                        (utc_now_iso(), rec["id"]),
                    )

        if not verified:
            attempts = int(challenge.get("failed_attempts") or 0) + 1
            if attempts >= MAX_CHALLENGE_ATTEMPTS:
                self.db.execute(
                    "DELETE FROM auth_challenges WHERE token_hash = ?",
                    (challenge["token_hash"],),
                )
                raise exceptions.AuthenticationError(
                    "Too many failed 2FA attempts. Please sign in again."
                )
            self.db.execute(
                "UPDATE auth_challenges SET failed_attempts = ? WHERE token_hash = ?",
                (attempts, challenge["token_hash"]),
            )
            raise exceptions.AuthenticationError("Invalid 2FA code or recovery code.")

        self.db.execute(
            "DELETE FROM auth_challenges WHERE token_hash = ?",
            (challenge["token_hash"],),
        )
        session_token = self._create_session(
            int(user["id"]), ip_address=ip_address, user_agent=user_agent
        )
        return _format_user(user), session_token

    def validate_session(self, raw_token: str | None) -> models.UserInfo | None:
        """Validate opaque session cookie token against SQLite with idle & absolute expiry."""
        if not raw_token:
            return None
        token_hash = _sha256_hex(raw_token)
        row = self.db.fetch_one(
            """
            SELECT s.token_hash, s.last_seen_at, s.expires_at,
                   u.id, u.username, u.display_name, u.role, u.folder_name,
                   u.totp_enabled, u.is_active, u.created_at
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ?
            """,
            (token_hash,),
        )
        if not row:
            return None

        now_dt = utc_now()
        expires_at = datetime.fromisoformat(row["expires_at"])
        last_seen_at = datetime.fromisoformat(row["last_seen_at"])
        idle_deadline = last_seen_at + timedelta(hours=self._config.session_idle_ttl_hours)

        if (
            not row["is_active"]
            or not row["totp_enabled"]
            or now_dt > expires_at
            or now_dt > idle_deadline
        ):
            self.db.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
            return None

        # Refresh last_seen_at at most every 5 minutes to avoid excessive SQLite writes.
        if (now_dt - last_seen_at).total_seconds() > 300:
            self.db.execute(
                "UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?",
                (now_dt.isoformat(), token_hash),
            )

        return _format_user(row)

    def revoke_session(self, raw_token: str | None) -> None:
        if not raw_token:
            return
        self.db.execute("DELETE FROM sessions WHERE token_hash = ?", (_sha256_hex(raw_token),))

    def revoke_all_user_sessions(self, user_id: int) -> None:
        self.db.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))

    def cleanup_expired(self) -> None:
        """Prune expired sessions and 2FA challenges."""
        now_iso = utc_now_iso()
        with self.db.transaction() as conn:
            conn.execute("DELETE FROM sessions WHERE expires_at < ?", (now_iso,))
            conn.execute("DELETE FROM auth_challenges WHERE expires_at < ?", (now_iso,))


__all__ = [
    "AuthService",
]
