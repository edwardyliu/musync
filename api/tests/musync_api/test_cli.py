from __future__ import annotations

from unittest.mock import MagicMock, patch

import pyotp
import pytest

from musync_api import cli


class TestCliCommands:
    def test_users_list_empty_and_populated_and_lifecycle_subcommands(
        self, isolated_env, capsys: pytest.CaptureFixture[str]
    ):
        with pytest.raises(SystemExit) as ex:
            cli.main(["users", "list"])
        assert ex.value.code == 0
        assert "No users registered yet" in capsys.readouterr().out

        # Create user with --defer-2fa and --no-navidrome-sync
        with pytest.raises(SystemExit) as ex:
            cli.main(
                [
                    "users",
                    "create",
                    "charlie",
                    "--display-name",
                    "Charlie",
                    "--password",
                    "CharliePass12345!",
                    "--defer-2fa",
                    "--no-navidrome-sync",
                ]
            )
        assert ex.value.code == 0
        assert "2FA deferred" in capsys.readouterr().out

        # List users
        with pytest.raises(SystemExit) as ex:
            cli.main(["users", "list"])
        assert ex.value.code == 0
        assert "charlie" in capsys.readouterr().out

        # Invite, disable, enable, reset-2fa, qr, delete
        for argv, expected in (
            (["users", "invite", "eve", "--display-name", "Eve"], "Claim URL path: /invite?token="),
            (["users", "disable", "charlie"], "now disabled"),
            (["users", "enable", "charlie"], "now enabled"),
            (["users", "reset-2fa", "charlie"], "Reset 2FA"),
            (["users", "qr", "charlie", "--activate-2fa"], "2FA activated immediately"),
            (["users", "delete", "charlie"], "Deleted user 'charlie'"),
        ):
            with pytest.raises(SystemExit) as ex:
                cli.main(argv)
            assert ex.value.code == 0
            assert expected in capsys.readouterr().out

        # Deleting missing user exits with code 1
        with pytest.raises(SystemExit) as ex:
            cli.main(["users", "delete", "nobody"])
        assert ex.value.code == 1
        assert "Error:" in capsys.readouterr().err

    def test_interactive_create_and_password_mismatch_and_serve(
        self, isolated_env, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
    ):
        # Password mismatch exits 1
        passwords = iter(["PasswordOne123!", "DifferentTwo123!"])
        monkeypatch.setattr("musync_api.cli.getpass.getpass", lambda _p: next(passwords))
        monkeypatch.setattr("sys.stdin.isatty", lambda: True)
        monkeypatch.setattr("builtins.input", lambda _p: "Frank")
        with pytest.raises(SystemExit) as ex:
            cli.main(["users", "create", "frank", "--no-navidrome-sync"])
        assert ex.value.code == 1
        assert "do not match" in capsys.readouterr().err

        # Interactive create with live 6-digit TOTP confirmation
        captured_secret: dict[str, str] = {}
        orig_render = cli._render_terminal_qr

        def _spy_render(uri: str, qr_out=None):
            # Extract secret from otpauth URI
            captured_secret["secret"] = uri.split("secret=")[1].split("&")[0]
            orig_render(uri, qr_out=qr_out)

        passwords2 = iter(["GracePassword123!", "GracePassword123!"])
        inputs = iter(["grace", "Grace"])

        def _fake_input(prompt: str) -> str:
            if "6-digit" in prompt:
                return pyotp.TOTP(captured_secret["secret"]).now()
            return next(inputs)

        monkeypatch.setattr("musync_api.cli.getpass.getpass", lambda _p: next(passwords2))
        monkeypatch.setattr("builtins.input", _fake_input)
        with patch("musync_api.cli._render_terminal_qr", side_effect=_spy_render):
            with pytest.raises(SystemExit) as ex:
                cli.main(["users", "create", "--no-navidrome-sync"])
        assert ex.value.code == 0
        out = capsys.readouterr().out
        assert "Two-factor authentication verified and enabled!" in out

        # `serve` subcommand delegates to uvicorn.run cleanly
        with patch("musync_api.cli.uvicorn.run", MagicMock()) as mock_run:
            with pytest.raises(SystemExit) as ex:
                cli.main(["serve", "--host", "127.0.0.1", "--port", "9000", "--env", "development"])
            assert ex.value.code == 0
            mock_run.assert_called_once()
