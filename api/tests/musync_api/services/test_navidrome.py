from __future__ import annotations

import logging
from unittest.mock import MagicMock, patch

import requests

from musync_api import configs
from musync_api.services import NavidromeService
from musync_api.services.navidrome import redact_secrets


class TestNavidromeService:
    def test_redact_secrets_masks_subsonic_credentials(self):
        url = "http://navidrome:4533/rest/startScan.view?u=navadmin&t=5f4dcc3b5aa765d6&s=abc123&v=1.16.1"
        redacted = redact_secrets(f"Max retries exceeded with url: {url} (Caused by X)")
        assert "5f4dcc3b5aa765d6" not in redacted
        assert "abc123" not in redacted
        assert "navadmin" not in redacted
        assert "t=***" in redacted and "s=***" in redacted and "v=1.16.1" in redacted

    def test_network_errors_never_log_subsonic_token(self, isolated_env, caplog):
        service = NavidromeService(musync_config=configs.get_config())
        leaked = requests.ConnectionError(
            "HTTPConnectionPool(host='navidrome'): Max retries exceeded with url: "
            "/rest/startScan.view?u=navadmin&t=deadbeefcafebabe&s=0011223344556677&f=json"
        )
        with (
            caplog.at_level(logging.ERROR),
            patch("musync_api.services.navidrome.requests.get", side_effect=leaked),
        ):
            ok, message = service._call_subsonic("startScan.view")
        assert ok is False
        assert "deadbeefcafebabe" not in message
        assert "deadbeefcafebabe" not in caplog.text
        assert "0011223344556677" not in caplog.text

    def test_verify_checks_subsonic_json_status(self, isolated_env):
        service = NavidromeService(musync_config=configs.get_config())

        ok_response = MagicMock(status_code=200)
        ok_response.json.return_value = {"subsonic-response": {"status": "ok"}}
        with patch("musync_api.services.navidrome.requests.get", return_value=ok_response):
            assert service.verify() is True

        # HTTP 200 with Subsonic auth failure must return False!
        fail_response = MagicMock(status_code=200)
        fail_response.json.return_value = {
            "subsonic-response": {
                "status": "failed",
                "error": {"code": 40, "message": "Wrong username or password"},
            }
        }
        with patch("musync_api.services.navidrome.requests.get", return_value=fail_response):
            assert service.verify() is False
            assert service.scan() is False

    def test_provision_user_and_library_creates_folder_library_and_user(self, isolated_env):
        service = NavidromeService(musync_config=configs.get_config())

        login_resp = MagicMock(status_code=200)
        login_resp.json.return_value = {"token": "jwt-1"}

        libs_resp = MagicMock(status_code=200, headers={})
        libs_resp.json.return_value = [{"id": 1, "name": "Shared", "path": "/music/shared"}]

        create_lib_resp = MagicMock(status_code=201, headers={})
        create_lib_resp.json.return_value = {"id": 2, "name": "Alice's Library", "path": "/music/alice"}

        users_resp = MagicMock(status_code=200, headers={})
        users_resp.json.return_value = []

        create_user_resp = MagicMock(status_code=201, headers={})
        create_user_resp.json.return_value = {"id": "u-alice", "userName": "alice"}

        assign_lib_resp = MagicMock(status_code=200, headers={})

        mock_session = MagicMock()
        mock_session.__enter__.return_value = mock_session
        mock_session.post.return_value = login_resp
        mock_session.request.side_effect = [
            libs_resp,
            create_lib_resp,
            users_resp,
            create_user_resp,
            assign_lib_resp,
        ]

        with patch("musync_api.services.navidrome.requests.Session", return_value=mock_session):
            ok, msg = service.provision_user_and_library(
                username="alice",
                display_name="Alice",
                password="AlicePassword123!",
                folder_name="alice",
                is_admin=False,
                include_shared=True,
            )

        assert ok is True
        assert "/music/alice" in msg
        assert (isolated_env["music_path"] / "alice").is_dir()

    def test_bootstrap_admin_if_needed_handles_created_and_already_exists(self, isolated_env):
        service = NavidromeService(musync_config=configs.get_config())

        created_resp = MagicMock(status_code=200)
        with patch("musync_api.services.navidrome.requests.post", return_value=created_resp) as post:
            assert service.bootstrap_admin_if_needed(max_attempts=1) is True
            post.assert_called_once()
            assert post.call_args.kwargs["json"] == {
                "username": "navadmin",
                "password": "navpass",
            }
            assert (isolated_env["music_path"] / "shared").is_dir()

        already_exists_resp = MagicMock(status_code=403)
        with patch(
            "musync_api.services.navidrome.requests.post", return_value=already_exists_resp
        ):
            assert service.bootstrap_admin_if_needed(max_attempts=1) is True
