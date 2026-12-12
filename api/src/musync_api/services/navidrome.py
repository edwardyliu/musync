from __future__ import annotations

import hashlib
import logging
import re
import secrets
import time
from pathlib import Path
from typing import Any

import requests

from musync_api.configs import MuSyncConfig, NavidromeConfig

# Subsonic token auth sends `u`, `t` (md5(password+salt)) and `s` as query parameters.
# A token/salt pair is replayable, so it must never reach logs or API error messages —
# but `requests` exceptions embed the full request URL in their string form.
_SECRET_QUERY_PARAMS_RE = re.compile(r"([?&](?:u|t|s|p|token|password)=)[^&\s'\")]*", re.IGNORECASE)


def redact_secrets(message: str) -> str:
    """Mask credential-bearing query parameters inside an error message or URL."""
    return _SECRET_QUERY_PARAMS_RE.sub(r"\1***", message)


class NavidromeService:
    """Navidrome client supporting Subsonic scans and native admin user/library provisioning."""

    def __init__(
        self,
        musync_config: MuSyncConfig,
        request_timeout: int = 10,
        subsonic_api_version: str = "1.16.1",
        subsonic_client_id: str = "musync",
    ) -> None:
        self.logger = logging.getLogger("NavidromeService")
        self._config: NavidromeConfig = musync_config.navidrome
        self.request_timeout = request_timeout
        self.subsonic_api_version = subsonic_api_version
        self.subsonic_client_id = subsonic_client_id

    @property
    def is_configured(self) -> bool:
        return bool(
            self._config.api_url and self._config.username and self._config.password
        )

    @property
    def base_url(self) -> str:
        return self._config.api_url.rstrip("/")

    def _subsonic_auth_params(self) -> dict[str, str]:
        """Build salted MD5 Subsonic token authentication parameters (per Subsonic 1.13+ spec)."""
        salt = secrets.token_hex(8)
        token = hashlib.md5((self._config.password + salt).encode("utf-8")).hexdigest()
        return {
            "u": self._config.username,
            "t": token,
            "s": salt,
            "v": self.subsonic_api_version,
            "c": self.subsonic_client_id,
            "f": "json",
        }

    def _call_subsonic(self, endpoint: str) -> tuple[bool, str | None]:
        if not self.is_configured:
            self.logger.warning("Navidrome credentials are not configured; skipping %s.", endpoint)
            return False, "Navidrome credentials are not configured"

        url = f"{self.base_url}/rest/{endpoint}"
        try:
            response = requests.get(
                url,
                params=self._subsonic_auth_params(),
                timeout=self.request_timeout,
            )
            if response.status_code != 200:
                msg = f"HTTP {response.status_code}"
                self.logger.error("Navidrome %s failed: %s", endpoint, msg)
                return False, msg

            payload = response.json()
            subsonic_resp = payload.get("subsonic-response", {})
            if subsonic_resp.get("status") == "ok":
                return True, None

            error = subsonic_resp.get("error", {})
            err_msg = f"Subsonic error {error.get('code')}: {error.get('message', 'unknown')}"
            self.logger.error("Navidrome %s returned error: %s", endpoint, err_msg)
            return False, err_msg
        except requests.RequestException as exc:
            safe_message = redact_secrets(str(exc))
            self.logger.error("Network error calling Navidrome %s: %s", endpoint, safe_message)
            return False, safe_message
        except ValueError as exc:
            self.logger.error("Invalid JSON from Navidrome %s: %s", endpoint, exc)
            return False, "Invalid JSON response from Navidrome"

    def verify(self) -> bool:
        """Verify Navidrome reachability and credentials via ping.view."""
        ok, _ = self._call_subsonic("ping.view")
        if ok:
            self.logger.info("Navidrome connection verified successfully.")
        return ok

    def scan(self) -> bool:
        """Trigger a Navidrome library scan across all configured libraries."""
        ok, _ = self._call_subsonic("startScan.view")
        if ok:
            self.logger.info("Navidrome library scan triggered successfully.")
        return ok

    # ---- Navidrome Native Admin API (for CLI user + per-user library provisioning) ----

    def _native_login(self, session: requests.Session) -> str:
        """Authenticate against Navidrome's native /auth/login and return a Bearer JWT."""
        response = session.post(
            f"{self.base_url}/auth/login",
            json={"username": self._config.username, "password": self._config.password},
            timeout=self.request_timeout,
        )
        response.raise_for_status()
        payload = response.json()
        token = payload.get("token")
        if not token:
            raise RuntimeError("Navidrome /auth/login did not return an auth token.")
        return str(token)

    def _native_request(
        self,
        session: requests.Session,
        token: str,
        method: str,
        path: str,
        json_body: dict[str, Any] | None = None,
    ) -> tuple[requests.Response, str]:
        """Execute an authenticated Navidrome /api/* call and track rotated Bearer JWTs."""
        response = session.request(
            method=method,
            url=f"{self.base_url}{path}",
            headers={"x-nd-authorization": f"Bearer {token}"},
            json=json_body,
            timeout=self.request_timeout,
        )
        # Navidrome rotates JWTs on successful requests via x-nd-authorization.
        rotated = response.headers.get("x-nd-authorization")
        next_token = rotated.removeprefix("Bearer ").strip() if rotated else token
        return response, next_token

    def ensure_user_folder(self, folder_name: str) -> Path:
        """Ensure the user's download folder exists inside the shared media root."""
        music_root = Path(self._config.music_path).resolve()
        user_dir = (music_root / folder_name).resolve()
        if not user_dir.is_relative_to(music_root):
            raise ValueError(f"Unsafe folder name: {folder_name}")
        user_dir.mkdir(parents=True, exist_ok=True)
        return user_dir

    def bootstrap_admin_if_needed(
        self,
        *,
        max_attempts: int = 5,
        retry_delay_seconds: float = 1.5,
    ) -> bool:
        """Idempotently create the initial Navidrome admin on first boot from .env.

        Navidrome exposes POST /auth/createAdmin exclusively when zero users exist
        (returning 403 Forbidden once initialized), so calling this at API startup
        bootstraps Navidrome automatically with no manual web/CLI admin creation.
        """
        # Always ensure the shared family media directory exists on boot.
        try:
            self.ensure_user_folder(self._config.shared_folder)
        except Exception as exc:
            self.logger.warning("Could not ensure shared folder: %s", redact_secrets(str(exc)))

        if not self.is_configured:
            self.logger.info(
                "NAVIDROME_USERNAME/PASSWORD not set; skipping Navidrome admin bootstrap."
            )
            return False

        url = f"{self.base_url}/auth/createAdmin"
        payload = {
            "username": self._config.username,
            "password": self._config.password,
        }

        for attempt in range(1, max_attempts + 1):
            try:
                response = requests.post(url, json=payload, timeout=self.request_timeout)
                if response.status_code in (200, 201):
                    self.logger.info(
                        "Bootstrapped initial Navidrome admin '%s' automatically.",
                        self._config.username,
                    )
                    return True
                if response.status_code == 403:
                    # Expected on every boot after initial setup: admin already exists.
                    self.logger.info("Navidrome admin already initialized.")
                    return True
                self.logger.warning(
                    "Unexpected HTTP %d from Navidrome /auth/createAdmin (attempt %d/%d).",
                    response.status_code,
                    attempt,
                    max_attempts,
                )
            except requests.RequestException as exc:
                self.logger.info(
                    "Waiting for Navidrome at %s (attempt %d/%d): %s",
                    self.base_url,
                    attempt,
                    max_attempts,
                    exc,
                )

            if attempt < max_attempts:
                time.sleep(retry_delay_seconds)

        self.logger.warning(
            "Could not reach Navidrome at %s to bootstrap admin; continuing startup.",
            self.base_url,
        )
        return False

    def provision_user_and_library(
        self,
        *,
        username: str,
        display_name: str,
        password: str,
        folder_name: str,
        is_admin: bool = False,
        include_shared: bool = True,
        navidrome_music_mount: str = "/music",
    ) -> tuple[bool, str]:
        """Provision a matching Navidrome user and personal library for seamless streaming.

        Always creates the user's folder on disk. When Navidrome admin credentials are
        configured, creates the personal library (/music/<folder_name>) and Navidrome user
        account with access to their personal library (and optionally the shared library).
        """
        self.ensure_user_folder(folder_name)

        if not self.is_configured:
            return (
                False,
                "Navidrome admin credentials are not configured in .env; skipped Navidrome user sync.",
            )

        personal_path = f"{navidrome_music_mount.rstrip('/')}/{folder_name}"
        shared_path = f"{navidrome_music_mount.rstrip('/')}/{self._config.shared_folder}"

        try:
            with requests.Session() as session:
                token = self._native_login(session)

                # 1. Inspect existing libraries to locate shared + personal library IDs.
                libs_resp, token = self._native_request(session, token, "GET", "/api/library")
                libs_resp.raise_for_status()
                libraries: list[dict[str, Any]] = libs_resp.json() or []

                personal_lib_id: Any | None = None
                shared_lib_id: Any | None = None
                for lib in libraries:
                    lib_path = str(lib.get("path") or "").rstrip("/")
                    if lib_path == personal_path:
                        personal_lib_id = lib.get("id")
                    elif lib_path == shared_path:
                        shared_lib_id = lib.get("id")

                # 2. Create personal library if it does not exist yet.
                if personal_lib_id is None:
                    create_lib_resp, token = self._native_request(
                        session,
                        token,
                        "POST",
                        "/api/library",
                        json_body={
                            "name": f"{display_name}'s Library",
                            "path": personal_path,
                        },
                    )
                    if create_lib_resp.status_code in (200, 201):
                        personal_lib_id = create_lib_resp.json().get("id")

                assigned_library_ids = [
                    lib_id
                    for lib_id in (
                        personal_lib_id,
                        shared_lib_id if include_shared else None,
                    )
                    if lib_id is not None
                ]

                # 3. Check if Navidrome user already exists; create if missing.
                users_resp, token = self._native_request(session, token, "GET", "/api/user")
                users_resp.raise_for_status()
                existing_users: list[dict[str, Any]] = users_resp.json() or []
                existing = next(
                    (
                        u
                        for u in existing_users
                        if str(u.get("userName") or "").lower() == username.lower()
                    ),
                    None,
                )

                if existing:
                    user_id = existing.get("id")
                    if user_id is not None and assigned_library_ids and not is_admin:
                        self._native_request(
                            session,
                            token,
                            "PUT",
                            f"/api/user/{user_id}/library",
                            json_body={"libraryIds": assigned_library_ids},
                        )
                    return (
                        True,
                        f"Navidrome user '{username}' already exists; ensured library '{personal_path}'.",
                    )

                user_payload: dict[str, Any] = {
                    "userName": username,
                    "name": display_name,
                    "password": password,
                    "isAdmin": is_admin,
                }
                if assigned_library_ids and not is_admin:
                    user_payload["libraryIds"] = assigned_library_ids

                create_user_resp, token = self._native_request(
                    session, token, "POST", "/api/user", json_body=user_payload
                )
                create_user_resp.raise_for_status()
                created_user_id = create_user_resp.json().get("id")

                # Explicitly assign libraries on Navidrome builds using /api/user/{id}/library.
                if created_user_id is not None and assigned_library_ids and not is_admin:
                    self._native_request(
                        session,
                        token,
                        "PUT",
                        f"/api/user/{created_user_id}/library",
                        json_body={"libraryIds": assigned_library_ids},
                    )

                return (
                    True,
                    f"Provisioned Navidrome user '{username}' with library '{personal_path}'"
                    + (" (+ shared library)." if include_shared and shared_lib_id is not None else "."),
                )
        except Exception as exc:
            self.logger.warning(
                "Navidrome user/library provisioning failed: %s", redact_secrets(str(exc))
            )
            return False, f"Navidrome provisioning skipped ({redact_secrets(str(exc))})"


__all__ = [
    "NavidromeService",
]
