from __future__ import annotations

from datetime import timedelta

import pyotp
import pytest

from musync_api import configs, db, exceptions, services
from musync_api.db.sqlite import utc_now


class TestAuthService:
    def _make_auth(self, isolated_env) -> services.AuthService:
        cfg = configs.get_config()
        return services.AuthService(config=cfg, db=db.MuSyncDatabase(cfg.auth.db_path))

    def test_validation_rules_and_user_lifecycle(self, isolated_env):
        auth = self._make_auth(isolated_env)

        with pytest.raises(exceptions.ValidationException):
            auth.create_user("A", "StrongPassword123!")  # too short / uppercase
        with pytest.raises(exceptions.ValidationException):
            auth.create_user("alice", "short")  # password < 10 chars
        with pytest.raises(exceptions.ValidationException):
            auth.create_user("alice", "x" * 257)  # password > 256 chars
        with pytest.raises(exceptions.ValidationException):
            auth.create_user("alice", "StrongPassword123!", folder_name="shared")  # reserved
        with pytest.raises(exceptions.ValidationException):
            auth.create_user("alice", "StrongPassword123!", folder_name="../escape")

        alice = auth.create_user("alice", "StrongPassword123!", display_name="Alice")
        assert alice.folder_name == "alice"

        with pytest.raises(exceptions.ValidationException):
            auth.create_user("alice", "AnotherStrongPass1!")  # duplicate

        # List, disable, re-enable, reset-2fa, delete
        assert len(auth.list_users()) == 1
        disabled = auth.set_user_active("alice", False)
        assert disabled.is_active is False
        with pytest.raises(exceptions.AuthenticationError):
            auth.login_password("alice", "StrongPassword123!")

        auth.set_user_active("alice", True)
        auth.reset_user_totp("alice")
        auth.delete_user("alice")
        assert auth.list_users() == []

        # Unknown user actions raise ValidationException
        with pytest.raises(exceptions.ValidationException):
            auth.reset_user_totp("ghost")
        with pytest.raises(exceptions.ValidationException):
            auth.set_user_active("ghost", False)
        with pytest.raises(exceptions.ValidationException):
            auth.delete_user("ghost")

    def test_bootstrap_admin_and_lockout_and_session_expiry(self, isolated_env, monkeypatch):
        monkeypatch.setenv("MUSYNC_ADMIN_USERNAME", "rootadmin")
        monkeypatch.setenv("MUSYNC_ADMIN_PASSWORD", "BootstrapPass12345!")
        configs.reset_config()
        auth = self._make_auth(isolated_env)

        admin = auth.bootstrap_admin_if_configured()
        assert admin is not None and admin.username == "rootadmin"
        # Calling again when users exist is a no-op
        assert auth.bootstrap_admin_if_configured() is None

        # Unknown user fails with AuthenticationError (equalized timing)
        with pytest.raises(exceptions.AuthenticationError):
            auth.login_password("nobody", "WrongPass123!")

        # 5 wrong passwords trigger temporary lockout
        for _ in range(5):
            with pytest.raises(exceptions.AuthenticationError):
                auth.login_password("rootadmin", "WrongPassword123!")
        with pytest.raises(exceptions.RateLimitError):
            auth.login_password("rootadmin", "BootstrapPass12345!")

        # Clear lockout manually, verify CLI confirmation + session idle/absolute expiration
        auth.db.execute("UPDATE users SET locked_until = NULL, failed_login_attempts = 0")
        secret, _uri, _codes = auth.get_or_create_user_totp_provisioning("rootadmin")
        with pytest.raises(exceptions.AuthenticationError):
            auth.confirm_cli_totp_enrollment("rootadmin", "000000")

        rec_codes = auth.confirm_cli_totp_enrollment("rootadmin", pyotp.TOTP(secret).now())
        assert len(rec_codes) == 8

        # Create session and test validation + idle timeout + revoke_all + cleanup
        token = auth._create_session(admin.id, ip_address="1.2.3.4", user_agent="pytest")
        assert auth.validate_session(None) is None
        assert auth.validate_session("nonexistent") is None
        assert auth.validate_session(token) is not None

        # Force last_seen_at > 5 min ago to trigger refresh branch
        old_seen = (utc_now() - timedelta(minutes=10)).isoformat()
        auth.db.execute("UPDATE sessions SET last_seen_at = ?", (old_seen,))
        assert auth.validate_session(token) is not None

        # Force idle timeout exceeded -> session invalidated
        expired_seen = (utc_now() - timedelta(hours=200)).isoformat()
        auth.db.execute("UPDATE sessions SET last_seen_at = ?", (expired_seen,))
        assert auth.validate_session(token) is None

        token2 = auth._create_session(admin.id)
        auth.revoke_all_user_sessions(admin.id)
        assert auth.validate_session(token2) is None
        auth.revoke_session(None)
        auth.cleanup_expired()

    def test_invites_and_challenge_errors_and_bad_fernet_key(self, isolated_env):
        auth = self._make_auth(isolated_env)
        invite = auth.create_invite(username="dana", display_name="Dana")
        assert len(auth.list_active_invites()) == 1

        # Expired invite rejected
        past = (utc_now() - timedelta(hours=1)).isoformat()
        auth.db.execute("UPDATE invites SET expires_at = ? WHERE id = ?", (past, invite.id))
        with pytest.raises(exceptions.AuthenticationError):
            auth.claim_invite(invite.token or "", "DanaPassword123!")

        with pytest.raises(exceptions.AuthenticationError):
            auth.claim_invite("invalid-token-value-123456", "DanaPassword123!")

        # Duplicate invite for existing user rejected
        auth.create_user("dana", "DanaPassword123!")
        with pytest.raises(exceptions.ValidationException):
            auth.create_invite(username="dana")

        # Expired/missing challenge rejected
        with pytest.raises(exceptions.AuthenticationError):
            auth.begin_totp_setup("bad-challenge-token-123456")

        login_res = auth.login_password("dana", "DanaPassword123!")
        assert login_res.challenge_token
        # Calling confirm before begin_totp_setup raises ValidationException
        with pytest.raises(exceptions.ValidationException):
            auth.confirm_totp_setup(login_res.challenge_token, "123456")

        # Begin setup then test invalid code + expired challenge
        setup = auth.begin_totp_setup(login_res.challenge_token)
        # Re-calling begin_totp_setup reuses same pending secret
        assert auth.begin_totp_setup(login_res.challenge_token).secret == setup.secret
        with pytest.raises(exceptions.AuthenticationError):
            auth.confirm_totp_setup(login_res.challenge_token, "000000")

        auth.db.execute("UPDATE auth_challenges SET expires_at = ?", (past,))
        with pytest.raises(exceptions.AuthenticationError):
            auth.begin_totp_setup(login_res.challenge_token)

        # Bad encrypted ciphertext raises AuthenticationError
        with pytest.raises(exceptions.AuthenticationError):
            auth._decrypt_secret("not-valid-fernet-token")
