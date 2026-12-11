from __future__ import annotations

import argparse
import getpass
import io
import os
import sys
from pathlib import Path

import segno
import uvicorn

from musync_api import configs, db, exceptions, services


def _build_auth_service() -> services.AuthService:
    config = configs.get_config()
    database = db.MuSyncDatabase(config.auth.db_path)
    return services.AuthService(config=config, db=database)


def _render_terminal_qr(otpauth_uri: str, qr_out: str | None = None) -> None:
    """Print a scannable QR code in the terminal and optionally save an SVG/PNG image."""
    qr = segno.make(otpauth_uri, error="m")
    buf = io.StringIO()
    try:
        qr.terminal(out=buf, compact=True)
        print(buf.getvalue())
    except UnicodeEncodeError:
        # Fallback for non-UTF8 Windows consoles that cannot render Unicode block characters.
        buf = io.StringIO()
        qr.terminal(out=buf, compact=False)
        print(buf.getvalue())

    if qr_out:
        out_path = Path(qr_out).expanduser().resolve()
        out_path.parent.mkdir(parents=True, exist_ok=True)
        ext = out_path.suffix.lower()
        if ext == ".png":
            qr.save(out_path.as_posix(), kind="png", scale=8, border=2)
        else:
            qr.save(out_path.as_posix(), kind="svg", scale=8, border=2)
        print(f"Saved scannable QR image to: {out_path}")


def _print_recovery_codes(recovery_codes: list[str]) -> None:
    if not recovery_codes:
        return
    print("\nBackup recovery codes (save once; each code works once if phone is lost):")
    for idx in range(0, len(recovery_codes), 2):
        pair = recovery_codes[idx : idx + 2]
        print("  " + "    ".join(pair))


def _cmd_serve(args: argparse.Namespace) -> int:
    if args.env:
        os.environ["MUSYNC_ENV"] = args.env
    elif "MUSYNC_ENV" not in os.environ:
        os.environ["MUSYNC_ENV"] = "production"

    config = configs.get_config()
    uvicorn.run(
        "musync_api.server:app",
        host=args.host or config.api.host,
        port=args.port or config.api.port,
        reload=args.reload if args.reload is not None else config.api.reload,
        proxy_headers=config.api.trust_proxy_headers,
        forwarded_allow_ips="*" if config.api.trust_proxy_headers else "127.0.0.1",
        server_header=False,
    )
    return 0


def _cmd_users_create(args: argparse.Namespace) -> int:
    auth = _build_auth_service()
    username = (args.username or "").strip()
    if not username:
        username = input("Username (lowercase, e.g. alice): ").strip().lower()

    display_name = args.display_name
    if not display_name and sys.stdin.isatty():
        default_display = username.capitalize()
        entered = input(f"Display name [{default_display}]: ").strip()
        display_name = entered or default_display

    password = args.password
    if not password:
        password = getpass.getpass("Password (min 10 chars): ")
        confirm = getpass.getpass("Confirm password: ")
        if password != confirm:
            print("Error: passwords do not match.", file=sys.stderr)
            return 1

    user = auth.create_user(
        username=username,
        password=password,
        role="admin" if args.admin else "member",
        display_name=display_name,
        folder_name=args.folder,
    )
    print(
        f"\nCreated MuSync {user.role} user '{user.username}' "
        f"(download folder: /{user.folder_name})."
    )

    # Create user folder and provision matching Navidrome user + personal library when configured
    navidrome = services.NavidromeService(musync_config=configs.get_config())
    if args.no_navidrome_sync:
        navidrome.ensure_user_folder(user.folder_name)
    else:
        synced, nav_msg = navidrome.provision_user_and_library(
            username=user.username,
            display_name=user.display_name,
            password=password,
            folder_name=user.folder_name,
            is_admin=args.admin,
            include_shared=not args.personal_only,
        )
        print(f"Navidrome sync: {nav_msg}")
        if not synced:
            print(
                f"  Fallback CLI inside Navidrome container:\n"
                f"  docker compose exec -it navidrome navidrome user create "
                f"--username {user.username} --name \"{user.display_name}\""
                + (" --admin" if args.admin else "")
            )

    if args.defer_2fa:
        print("2FA deferred: user will scan their QR code on first web sign-in.")
        return 0

    secret, otpauth_uri, recovery_codes = auth.get_or_create_user_totp_provisioning(
        user.username,
        rotate=False,
        activate=args.activate_2fa,
    )

    print("\nScan this QR code with Google Authenticator, Authy, Bitwarden, or 1Password:\n")
    _render_terminal_qr(otpauth_uri, qr_out=args.qr_out)
    print(f"Manual setup key : {secret}")
    print(f"otpauth URI      : {otpauth_uri}")

    if args.activate_2fa:
        print("\n2FA activated immediately.")
        _print_recovery_codes(recovery_codes)
        return 0

    if not sys.stdin.isatty():
        print(
            "\nNon-interactive terminal detected: 2FA secret is stored and ready. "
            "User will confirm their 6-digit code on first web sign-in "
            "(or pass --activate-2fa to activate immediately)."
        )
        return 0

    # Interactive confirmation right in the CLI
    for attempt in range(1, 4):
        code = input(
            "\nEnter 6-digit code from authenticator app to activate now "
            "(or press Enter to verify on first web login): "
        ).strip()
        if not code:
            print("2FA secret saved; user will confirm their 6-digit code on first web login.")
            return 0
        try:
            confirmed_codes = auth.confirm_cli_totp_enrollment(user.username, code)
            print("\nTwo-factor authentication verified and enabled!")
            _print_recovery_codes(confirmed_codes)
            return 0
        except exceptions.AuthenticationError as exc:
            print(f"Attempt {attempt}/3 failed: {exc}", file=sys.stderr)

    print(
        "Could not verify code in CLI; 2FA secret remains saved for first-login verification.",
        file=sys.stderr,
    )
    return 0


def _cmd_users_qr(args: argparse.Namespace) -> int:
    auth = _build_auth_service()
    secret, otpauth_uri, recovery_codes = auth.get_or_create_user_totp_provisioning(
        args.username,
        rotate=args.rotate,
        activate=args.activate_2fa,
    )
    action = "Rotated" if args.rotate else "Showing"
    print(f"\n{action} TOTP 2FA QR code for '{args.username}':\n")
    _render_terminal_qr(otpauth_uri, qr_out=args.qr_out)
    print(f"Manual setup key : {secret}")
    print(f"otpauth URI      : {otpauth_uri}")

    if args.activate_2fa:
        print("\n2FA activated immediately.")
        _print_recovery_codes(recovery_codes)
    elif args.rotate:
        print("\nAll existing sessions were revoked. User will verify this new QR on next login.")
    return 0


def _cmd_users_invite(args: argparse.Namespace) -> int:
    auth = _build_auth_service()
    invite = auth.create_invite(
        username=args.username,
        display_name=args.display_name,
        folder_name=args.folder,
        role="admin" if args.admin else "member",
    )
    print(f"Created invite for '{invite.username}' (folder: /{invite.folder_name}, role: {invite.role})")
    print(f"Expires at: {invite.expires_at}")
    print(f"Invite token: {invite.token}")
    print(f"Claim URL path: /invite?token={invite.token}")
    return 0


def _cmd_users_list(_args: argparse.Namespace) -> int:
    auth = _build_auth_service()
    users = auth.list_users()
    if not users:
        print("No users registered yet. Create an admin with: musync-api users create <username> --admin")
        return 0
    print(f"{'ID':<4} {'USERNAME':<16} {'ROLE':<8} {'FOLDER':<16} {'2FA':<6} {'ACTIVE':<7}")
    print("-" * 64)
    for user in users:
        print(
            f"{user.id:<4} {user.username:<16} {user.role:<8} "
            f"{user.folder_name:<16} {'yes' if user.totp_enabled else 'no':<6} "
            f"{'yes' if user.is_active else 'no':<7}"
        )
    return 0


def _cmd_users_reset_2fa(args: argparse.Namespace) -> int:
    auth = _build_auth_service()
    auth.reset_user_totp(args.username)
    print(f"Reset 2FA and revoked all sessions for '{args.username}'.")
    return 0


def _cmd_users_set_active(args: argparse.Namespace, active: bool) -> int:
    auth = _build_auth_service()
    user = auth.set_user_active(args.username, active=active)
    state = "enabled" if user.is_active else "disabled"
    print(f"User '{user.username}' is now {state}.")
    return 0


def _cmd_users_delete(args: argparse.Namespace) -> int:
    auth = _build_auth_service()
    auth.delete_user(args.username)
    print(f"Deleted user '{args.username}' (downloaded media files were not deleted).")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="musync-api",
        description="MuSync self-hosted music/podcast downloader API & family user CLI.",
    )
    subparsers = parser.add_subparsers(dest="command")

    serve_parser = subparsers.add_parser("serve", help="Run the MuSync API server")
    serve_parser.add_argument("--host", default=None)
    serve_parser.add_argument("--port", type=int, default=None)
    serve_parser.add_argument("--env", default=None, choices=["development", "production"])
    serve_parser.add_argument("--reload", action="store_true", default=None)
    serve_parser.set_defaults(handler=_cmd_serve)

    users_parser = subparsers.add_parser("users", help="Manage family accounts and TOTP 2FA")
    users_sub = users_parser.add_subparsers(dest="users_command", required=True)

    create_p = users_sub.add_parser(
        "create", help="Create a family user and display a scannable TOTP 2FA QR code"
    )
    create_p.add_argument("username", nargs="?", default=None, help="Login username (prompts if omitted)")
    create_p.add_argument("--admin", action="store_true", help="Grant admin role")
    create_p.add_argument("--display-name", default=None)
    create_p.add_argument("--folder", default=None, help="Per-user download folder slug")
    create_p.add_argument("--password", default=None, help="Password (omit to prompt securely)")
    create_p.add_argument(
        "--qr-out", default=None, help="Optional output file path (.svg or .png) for the QR code"
    )
    create_p.add_argument(
        "--activate-2fa",
        action="store_true",
        help="Activate 2FA immediately and print backup recovery codes without interactive prompt",
    )
    create_p.add_argument(
        "--defer-2fa",
        action="store_true",
        help="Skip CLI QR display and require QR setup on first web sign-in",
    )
    create_p.add_argument(
        "--no-navidrome-sync",
        action="store_true",
        help="Skip automatic Navidrome user & personal library provisioning",
    )
    create_p.add_argument(
        "--personal-only",
        action="store_true",
        help="Grant Navidrome access only to the user's personal library (exclude shared library)",
    )
    create_p.set_defaults(handler=_cmd_users_create)

    qr_p = users_sub.add_parser("qr", help="Display or rotate a user's TOTP 2FA QR code")
    qr_p.add_argument("username")
    qr_p.add_argument(
        "--rotate",
        action="store_true",
        help="Generate a brand-new TOTP secret and revoke active sessions",
    )
    qr_p.add_argument(
        "--qr-out", default=None, help="Optional output file path (.svg or .png) for the QR code"
    )
    qr_p.add_argument(
        "--activate-2fa",
        action="store_true",
        help="Activate 2FA immediately and print backup recovery codes",
    )
    qr_p.set_defaults(handler=_cmd_users_qr)

    invite_p = users_sub.add_parser("invite", help="Generate a one-time invite link for a family member")
    invite_p.add_argument("username")
    invite_p.add_argument("--admin", action="store_true", help="Grant admin role")
    invite_p.add_argument("--display-name", default=None)
    invite_p.add_argument("--folder", default=None, help="Per-user download folder slug")
    invite_p.set_defaults(handler=_cmd_users_invite)

    list_p = users_sub.add_parser("list", help="List all family accounts")
    list_p.set_defaults(handler=_cmd_users_list)

    reset_p = users_sub.add_parser("reset-2fa", help="Reset a user's TOTP 2FA enrollment")
    reset_p.add_argument("username")
    reset_p.set_defaults(handler=_cmd_users_reset_2fa)

    disable_p = users_sub.add_parser("disable", help="Disable a user and revoke their sessions")
    disable_p.add_argument("username")
    disable_p.set_defaults(handler=lambda a: _cmd_users_set_active(a, False))

    enable_p = users_sub.add_parser("enable", help="Re-enable a disabled user")
    enable_p.add_argument("username")
    enable_p.set_defaults(handler=lambda a: _cmd_users_set_active(a, True))

    delete_p = users_sub.add_parser("delete", help="Delete a user record")
    delete_p.add_argument("username")
    delete_p.set_defaults(handler=_cmd_users_delete)

    return parser


def main(argv: list[str] | None = None) -> None:
    parser = build_parser()
    args = parser.parse_args(argv)
    if not getattr(args, "command", None):
        args = parser.parse_args(["serve"])
    try:
        exit_code = args.handler(args)
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)
    sys.exit(exit_code)


if __name__ == "__main__":
    main()
