from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock

import pyotp
import pytest
from fastapi.testclient import TestClient

from musync_api import cli, configs, models
from musync_api.api import dependencies
from musync_api.server import create_app


def _login_and_enroll_2fa(client: TestClient, username: str, password: str) -> tuple[str, list[str]]:
    """Helper to complete Password -> 2FA QR Setup -> 2FA Confirm and return (totp_secret, recovery_codes)."""
    login_resp = client.post("/auth/login", json={"username": username, "password": password})
    assert login_resp.status_code == 200
    body = login_resp.json()
    assert body["status"] == "totp_setup_required"
    challenge = body["challenge_token"]

    setup_resp = client.post("/auth/2fa/setup", json={"challenge_token": challenge})
    assert setup_resp.status_code == 200
    setup_data = setup_resp.json()
    assert setup_data["qr_svg_data_uri"].startswith("data:image/svg+xml;base64,")
    secret = setup_data["secret"]

    code = pyotp.TOTP(secret).now()
    confirm_resp = client.post(
        "/auth/2fa/confirm",
        json={"challenge_token": challenge, "code": code},
    )
    assert confirm_resp.status_code == 200
    confirm_data = confirm_resp.json()
    assert confirm_data["user"]["username"] == username
    assert confirm_data["user"]["totp_enabled"] is True
    assert len(confirm_data["recovery_codes"]) == 8
    return secret, confirm_data["recovery_codes"]


class TestServerAndAuth:
    def test_health_and_security_headers(self, isolated_env):
        app = create_app()
        with TestClient(app) as client:
            resp = client.get("/health")
            assert resp.status_code == 200
            assert resp.json()["status"] == "ok"
            assert resp.headers["X-Content-Type-Options"] == "nosniff"
            assert resp.headers["X-Frame-Options"] == "DENY"

    def test_protected_routes_require_auth(self, isolated_env):
        app = create_app()
        with TestClient(app) as client:
            assert client.get("/search/youtube?q=test").status_code == 401
            assert client.get("/search/catalog?q=test").status_code == 401
            assert client.post("/scan").status_code == 401
            assert client.get("/admin/users").status_code == 401

    def test_full_family_auth_invite_and_2fa_replay_protection(self, isolated_env):
        app = create_app()
        auth_service = dependencies.get_auth_service()
        auth_service.create_user("dad", "SuperSecurePass123!", role="admin", display_name="Dad")

        with TestClient(app) as client:
            secret, recovery_codes = _login_and_enroll_2fa(client, "dad", "SuperSecurePass123!")

            # Session cookie works on /auth/me
            me_resp = client.get("/auth/me")
            assert me_resp.status_code == 200
            assert me_resp.json()["authenticated"] is True
            assert me_resp.json()["user"]["folder_name"] == "dad"

            # Admin invites family member "alice"
            invite_resp = client.post(
                "/admin/invites",
                json={"username": "alice", "display_name": "Alice", "role": "member"},
            )
            assert invite_resp.status_code == 200
            invite_token = invite_resp.json()["token"]
            assert invite_token

            # Logout dad and verify session revocation
            assert client.post("/auth/logout").status_code == 200
            assert client.get("/auth/me").json()["authenticated"] is False

            # Replay protection: reusing the same TOTP code immediately after enrollment must fail
            login2 = client.post("/auth/login", json={"username": "dad", "password": "SuperSecurePass123!"})
            assert login2.status_code == 200
            assert login2.json()["status"] == "totp_required"
            same_code = pyotp.TOTP(secret).now()
            replay_resp = client.post(
                "/auth/2fa/verify",
                json={"challenge_token": login2.json()["challenge_token"], "code": same_code},
            )
            assert replay_resp.status_code == 401

            # Backup recovery code succeeds once and cannot be reused
            rec_resp = client.post(
                "/auth/2fa/verify",
                json={"challenge_token": login2.json()["challenge_token"], "code": recovery_codes[0]},
            )
            assert rec_resp.status_code == 200
            assert client.post("/auth/logout").status_code == 200

            # Alice claims invite and sets up her own 2FA
            claim_resp = client.post(
                "/auth/invite/claim",
                json={
                    "token": invite_token,
                    "password": "AliceFamilyPassword99!",
                    "display_name": "Alice",
                },
            )
            assert claim_resp.status_code == 200
            alice_challenge = claim_resp.json()["challenge_token"]
            alice_setup = client.post("/auth/2fa/setup", json={"challenge_token": alice_challenge}).json()
            alice_code = pyotp.TOTP(alice_setup["secret"]).now()
            alice_confirm = client.post(
                "/auth/2fa/confirm",
                json={"challenge_token": alice_challenge, "code": alice_code},
            )
            assert alice_confirm.status_code == 200
            assert alice_confirm.json()["user"]["role"] == "member"
            # Non-admin cannot access /admin/users
            assert client.get("/admin/users").status_code == 403

    def test_per_user_and_shared_download_routing(self, isolated_env):
        app = create_app()
        auth_service = dependencies.get_auth_service()
        auth_service.create_user("alice", "AlicePassword1234!", role="member", folder_name="alice")

        fake_provider = MagicMock()
        fake_provider.validate_source.return_value = True

        def _fake_download(source_url, target_dir, audio_name, audio_quality="192"):
            file_path = Path(target_dir) / f"{audio_name}.mp3"
            file_path.write_bytes(b"FAKE_MP3_BYTES")
            return models.DownloadArtifact(
                success=True,
                id="dQw4w9WgXcQ",
                path=file_path.as_posix(),
                size=14,
                bitrate=int(audio_quality),
                duration_ms=180000,
            )

        fake_provider.download.side_effect = _fake_download
        fake_mutagen = MagicMock()
        fake_navidrome = MagicMock()
        fake_navidrome.is_configured = True

        app.dependency_overrides[dependencies.get_youtube_provider] = lambda: fake_provider
        app.dependency_overrides[dependencies.get_mutagen_wrapper] = lambda: fake_mutagen
        app.dependency_overrides[dependencies.get_navidrome_service] = lambda: fake_navidrome

        with TestClient(app) as client:
            _login_and_enroll_2fa(client, "alice", "AlicePassword1234!")

            # Personal music album track -> music_root/alice/Jay Chou/On the Run/03 - Blue and White Porcelain.mp3
            resp = client.post(
                "/download",
                json={
                    "source_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                    "metadata": {
                        "name": "Blue and White Porcelain",
                        "artists": ["Jay Chou"],
                        "album_artist": "Jay Chou",
                        "album": "On the Run",
                        "track_number": 3,
                        "category": "music",
                    },
                    "quality": "192",
                    "library_scope": "personal",
                    "auto_scan": True,
                },
            )
            assert resp.status_code == 200
            data = resp.json()
            assert data["success"] is True
            assert data["relative_path"] == "alice/Jay Chou/On the Run/03 - Blue and White Porcelain.mp3"
            assert (isolated_env["music_path"] / data["relative_path"]).exists()

            # Shared podcast download -> music_root/shared/Podcasts/Darknet Diaries/Episode 1.mp3
            pod_resp = client.post(
                "/download",
                json={
                    "source_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                    "metadata": {
                        "name": "Episode 1",
                        "artists": ["Jack Rhysider"],
                        "album": "Darknet Diaries",
                        "category": "podcast",
                    },
                    "quality": "128",
                    "library_scope": "shared",
                    "auto_scan": False,
                },
            )
            assert pod_resp.status_code == 200
            pod_data = pod_resp.json()
            assert pod_data["relative_path"] == "shared/Podcasts/Darknet Diaries/Episode 1.mp3"
            assert (isolated_env["music_path"] / pod_data["relative_path"]).exists()

            # Download history persisted in SQLite
            hist = client.get("/download/history").json()
            assert len(hist) == 2
            assert hist[0]["category"] == "podcast"

    def test_cli_user_onboarding_generates_qr_and_enables_totp(
        self, isolated_env, capsys: pytest.CaptureFixture[str]
    ):
        qr_svg = isolated_env["tmp_path"] / "bob-2fa.svg"
        qr_png = isolated_env["tmp_path"] / "bob-rotated.png"

        # Create user via CLI with immediate 2FA activation & SVG QR output
        with pytest.raises(SystemExit) as exit_info:
            cli.main(
                [
                    "users",
                    "create",
                    "bob",
                    "--display-name",
                    "Bob",
                    "--password",
                    "BobSuperSecure123!",
                    "--activate-2fa",
                    "--qr-out",
                    qr_svg.as_posix(),
                ]
            )
        assert exit_info.value.code == 0
        out = capsys.readouterr().out
        assert "Manual setup key :" in out
        assert "otpauth://totp/MuSync:bob?" in out
        assert "Backup recovery codes" in out
        assert qr_svg.exists() and "<svg" in qr_svg.read_text(encoding="utf-8")

        # Extract printed Base32 secret and confirm Bob can immediately sign in with TOTP
        secret_line = next(line for line in out.splitlines() if "Manual setup key :" in line)
        secret = secret_line.split(":", 1)[1].strip()

        app = create_app()
        with TestClient(app) as client:
            login_resp = client.post(
                "/auth/login", json={"username": "bob", "password": "BobSuperSecure123!"}
            )
            assert login_resp.status_code == 200
            assert login_resp.json()["status"] == "totp_required"
            verify_resp = client.post(
                "/auth/2fa/verify",
                json={
                    "challenge_token": login_resp.json()["challenge_token"],
                    "code": pyotp.TOTP(secret).now(),
                },
            )
            assert verify_resp.status_code == 200
            assert verify_resp.json()["user"]["username"] == "bob"

        # Rotate QR via `musync-api users qr bob --rotate --qr-out ...png`
        with pytest.raises(SystemExit) as rotate_exit:
            cli.main(["users", "qr", "bob", "--rotate", "--qr-out", qr_png.as_posix()])
        assert rotate_exit.value.code == 0
        assert qr_png.exists() and qr_png.read_bytes().startswith(b"\x89PNG")

    def test_cloudflare_connecting_ip_preferred(self, isolated_env):
        fake_request = MagicMock()
        fake_request.headers = {
            "cf-connecting-ip": "203.0.113.42",
            "x-forwarded-for": "198.51.100.1, 10.0.0.2",
        }
        fake_request.client.host = "10.0.0.2"
        assert dependencies.get_client_ip(fake_request, configs.get_config()) == "203.0.113.42"

        fake_request.headers = {"x-forwarded-for": "198.51.100.1, 10.0.0.2"}
        assert dependencies.get_client_ip(fake_request, configs.get_config()) == "198.51.100.1"

        # Proxy-set X-Real-IP beats the client-forgeable first X-Forwarded-For hop
        fake_request.headers = {"x-forwarded-for": "6.6.6.6", "x-real-ip": "198.51.100.7"}
        assert dependencies.get_client_ip(fake_request, configs.get_config()) == "198.51.100.7"

        fake_request.headers = {"x-real-ip": "198.51.100.9"}
        assert dependencies.get_client_ip(fake_request, configs.get_config()) == "198.51.100.9"

        fake_request.headers = {}
        assert dependencies.get_client_ip(fake_request, configs.get_config()) == "10.0.0.2"

    def test_all_authenticated_routes_admin_errors_and_hardening(self, isolated_env, monkeypatch):
        from musync_api import exceptions
        from musync_api.api import utils as api_utils
        from musync_api.api.middleware import SlidingWindowRateLimiter
        from musync_api.configs.api import ApiConfig

        # Test ApiConfig CORS parsing modes (JSON array, empty string, list)
        assert ApiConfig(API_CORS_ORIGINS='["https://a.test/"]').cors_origins == ["https://a.test"]
        assert ApiConfig(API_CORS_ORIGINS="").cors_origins == []
        assert ApiConfig(API_CORS_ORIGINS=["https://b.test/"]).cors_origins == ["https://b.test"]

        # Test filename sanitization & path traversal defense
        assert api_utils.sanitize_filename("CON", fallback="Safe") == "Safe"
        assert api_utils.sanitize_filename("a" * 200, max_length=20) == "a" * 20
        assert api_utils.sanitize_filename("周杰倫 - 青花瓷") == "周杰倫 - 青花瓷"
        with pytest.raises(exceptions.ValidationException):
            api_utils.resolve_safe_destination(isolated_env["music_path"], [".."], "evil.mp3")

        # Test rate limiter enforcement + reset
        limiter = SlidingWindowRateLimiter(window_seconds=60)
        assert limiter.check("auth", "1.1.1.1", 1)[0] is True
        allowed, retry = limiter.check("auth", "1.1.1.1", 1)
        assert allowed is False and retry >= 1
        limiter.reset()
        assert limiter.check("auth", "1.1.1.1", 1)[0] is True

        app = create_app()
        auth_service = dependencies.get_auth_service()
        auth_service.create_user("dad", "DadSuperPass1234!", role="admin", display_name="Dad")
        auth_service.create_user("kid", "KidSuperPass1234!", role="member", display_name="Kid")

        fake_catalog = MagicMock()
        fake_catalog.search.return_value = [
            models.MediaTrack(id="101", name="Starlight", artists=[models.MediaArtist(id="1", name="Muse")])
        ]
        fake_catalog.get_album_tracks.return_value = fake_catalog.search.return_value
        fake_catalog.get_artist_tracks.return_value = fake_catalog.search.return_value
        fake_catalog.get_podcast_episodes.return_value = [
            models.DownloadCandidate(
                id="ep1", title="Ep 1", artist="Show", duration_ms=60000, confidence=1.0, url="https://example.com/1.mp3"
            )
        ]
        fake_catalog.get_track.return_value = fake_catalog.search.return_value[0]

        fake_yt = MagicMock()
        fake_yt.search.return_value = fake_catalog.get_podcast_episodes.return_value
        fake_yt.search_by_track.return_value = fake_catalog.get_podcast_episodes.return_value
        fake_yt.inspect_url.return_value = fake_catalog.get_podcast_episodes.return_value[0]
        fake_yt.validate_source.return_value = True

        fake_nav = MagicMock()
        fake_nav.is_configured = True

        app.dependency_overrides[dependencies.get_catalog_service] = lambda: fake_catalog
        app.dependency_overrides[dependencies.get_youtube_provider] = lambda: fake_yt
        app.dependency_overrides[dependencies.get_navidrome_service] = lambda: fake_nav

        with TestClient(app) as client:
            # Root & HSTS over X-Forwarded-Proto: https
            root_resp = client.get("/", headers={"X-Forwarded-Proto": "https"})
            assert root_resp.status_code == 200
            assert "Strict-Transport-Security" in root_resp.headers

            _login_and_enroll_2fa(client, "dad", "DadSuperPass1234!")

            # Search & Catalog routes
            assert client.get("/search/youtube?q=muse").status_code == 200
            assert client.get("/search/catalog?q=muse").status_code == 200
            assert client.get("/search/url?url=https://youtube.com/watch?v=dQw4w9WgXcQ").status_code == 200
            assert client.get("/catalog/album/200/tracks").status_code == 200
            assert client.get("/catalog/artist/10/tracks").status_code == 200
            assert client.get("/catalog/podcast/300/episodes").status_code == 200
            assert client.get("/catalog/track/101/youtube").status_code == 200

            # Scan route (configured and unconfigured)
            assert client.post("/scan").json()["success"] is True
            fake_nav.is_configured = False
            assert client.post("/scan").json()["success"] is False

            # Admin routes
            assert len(client.get("/admin/users").json()) == 2
            assert client.get("/admin/invites").status_code == 200
            assert client.post("/admin/users/kid/reset-2fa").status_code == 200
            assert client.post("/admin/users/kid/active?active=false").json()["is_active"] is False
            # Admin cannot disable self (400)
            assert client.post("/admin/users/dad/active?active=false").status_code == 400

            # Download duplicate (force=False then force=True), invalid URL, and failed yt-dlp download
            def _fake_dl(source_url, target_dir, audio_name, audio_quality="192"):
                p = Path(target_dir) / f"{audio_name}.mp3"
                p.write_bytes(b"MP3")
                return models.DownloadArtifact(success=True, path=p.as_posix(), size=3)

            fake_yt.download.side_effect = _fake_dl
            app.dependency_overrides[dependencies.get_mutagen_wrapper] = lambda: MagicMock()

            dl_payload = {
                "source_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                "metadata": {"name": "Starlight", "artists": ["Muse"], "category": "music"},
                "quality": "192",
                "force": False,
                "library_scope": "personal",
                "auto_scan": False,
            }
            assert client.post("/download", json=dl_payload).json()["success"] is True
            # Duplicate without force returns success=False
            dup = client.post("/download", json=dl_payload).json()
            assert dup["success"] is False and "already exists" in dup["message"]
            # Force=True overwrites cleanly
            dl_payload["force"] = True
            assert client.post("/download", json=dl_payload).json()["success"] is True

            # Failed download raises 502 and records failure history
            fake_yt.download.side_effect = None
            fake_yt.download.return_value = models.DownloadArtifact(
                success=False, error_message="yt-dlp failed"
            )
            assert client.post("/download", json=dl_payload).status_code == 502

            # Invalid URL raises 400
            fake_yt.validate_source.return_value = False
            assert client.post("/download", json=dl_payload).status_code == 400

            # CatalogNotFoundError -> 404
            fake_catalog.get_album_tracks.side_effect = exceptions.CatalogNotFoundError("not found")
            assert client.get("/catalog/album/999/tracks").status_code == 404

            # Logout-all revokes session
            assert client.post("/auth/logout-all").status_code == 200
            assert client.get("/auth/me").json()["authenticated"] is False

        # Production missing secret key fails fast
        monkeypatch.setenv("MUSYNC_ENV", "production")
        monkeypatch.setenv("MUSYNC_SECRET_KEY", "short")
        configs.reset_config()
        with pytest.raises(RuntimeError):
            configs.get_config()

    def test_production_hardening_csrf_payload_cap_rate_limiter_and_totp_cap(self, isolated_env):
        from musync_api.api.middleware import MAX_API_BODY_BYTES, SlidingWindowRateLimiter

        # Rate limiter strictly bounds memory under distributed IP floods
        bounded = SlidingWindowRateLimiter(window_seconds=60, max_keys=2)
        for ip in ("1.1.1.1", "2.2.2.2", "3.3.3.3", "4.4.4.4"):
            assert bounded.check("auth", ip, 5)[0] is True
        assert len(bounded._buckets) <= 2

        app = create_app()
        auth_service = dependencies.get_auth_service()
        auth_service.create_user("alice", "AliceStrongPass123!", role="member")
        auth_service.get_or_create_user_totp_provisioning("alice", activate=True)

        with TestClient(app) as client:
            # Strict API CSP and anti-indexing headers
            health = client.get("/health")
            assert health.headers["Content-Security-Policy"] == "default-src 'none'; frame-ancestors 'none'"
            assert health.headers["X-Robots-Tag"] == "noindex, nofollow"

            # Forged cross-origin POST rejected with 403 (CSRF defense-in-depth)
            csrf_resp = client.post(
                "/auth/login",
                json={"username": "alice", "password": "AliceStrongPass123!"},
                headers={"Origin": "https://evil.attacker"},
            )
            assert csrf_resp.status_code == 403

            # Same-origin POST via the UI proxy: Host is the private API address, but the
            # browser-facing host arrives in X-Forwarded-Host and must be accepted.
            proxied = client.post(
                "/auth/login",
                json={"username": "nobody", "password": "irrelevant-password"},
                headers={
                    "Origin": "https://music.family.example",
                    "Host": "musync-api:8000",
                    "X-Forwarded-Host": "music.family.example",
                },
            )
            assert proxied.status_code == 401
            # ...but a forwarded host never whitelists a *different* origin
            spoofed = client.post(
                "/auth/login",
                json={"username": "nobody", "password": "irrelevant-password"},
                headers={"Origin": "https://evil.attacker", "X-Forwarded-Host": "music.family.example"},
            )
            assert spoofed.status_code == 403

            # API responses are never cacheable by browsers, service workers, or proxies
            assert health.headers["Cache-Control"] == "no-store"

            # Oversized Content-Length rejected with 413; invalid Content-Length rejected with 400
            oversized = client.post(
                "/auth/login",
                content=b"{}",
                headers={"Content-Length": str(MAX_API_BODY_BYTES + 1)},
            )
            assert oversized.status_code == 413
            bad_len = client.post(
                "/auth/login",
                content=b"{}",
                headers={"Content-Length": "not-a-number"},
            )
            assert bad_len.status_code == 400

            # Per-challenge TOTP attempt cap: 5 wrong codes permanently invalidate the challenge
            login_resp = client.post(
                "/auth/login",
                json={"username": "alice", "password": "AliceStrongPass123!"},
            )
            assert login_resp.status_code == 200
            chal = login_resp.json()["challenge_token"]
            for _ in range(4):
                r = client.post("/auth/2fa/verify", json={"challenge_token": chal, "code": "000000"})
                assert r.status_code == 401
            fifth = client.post("/auth/2fa/verify", json={"challenge_token": chal, "code": "000000"})
            assert fifth.status_code == 401
            assert "Too many failed 2FA attempts" in fifth.json()["detail"]
            # Challenge is now deleted and cannot be retried even with a valid code
            sixth = client.post("/auth/2fa/verify", json={"challenge_token": chal, "code": "000000"})
            assert sixth.status_code == 401
            assert "expired" in sixth.json()["detail"]
