from __future__ import annotations

from pathlib import Path

import pytest

from musync_api import configs
from musync_api.api import dependencies


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provide an isolated SQLite DB, music root, and secret key per test."""
    db_path = tmp_path / "data" / "musync.db"
    music_path = tmp_path / "music"
    music_path.mkdir(parents=True, exist_ok=True)

    monkeypatch.setenv("MUSYNC_ENV", "development")
    monkeypatch.setenv("MUSYNC_SECRET_KEY", "test-secret-key-with-plenty-of-entropy-1234567890")
    monkeypatch.setenv("MUSYNC_DB_PATH", db_path.as_posix())
    monkeypatch.setenv("NAVIDROME_MUSIC_PATH", music_path.as_posix())
    monkeypatch.setenv("NAVIDROME_SHARED_FOLDER", "shared")
    monkeypatch.setenv("NAVIDROME_API_URL", "http://localhost:4533")
    monkeypatch.setenv("NAVIDROME_USERNAME", "navadmin")
    monkeypatch.setenv("NAVIDROME_PASSWORD", "navpass")
    monkeypatch.setenv("API_CORS_ORIGINS", "http://localhost:3000,https://musync.home.arpa")
    monkeypatch.setenv("API_RATE_LIMIT_AUTH_PER_MINUTE", "100")

    configs.reset_config()
    dependencies.reset_dependencies()

    yield {"tmp_path": tmp_path, "db_path": db_path, "music_path": music_path}

    configs.reset_config()
    dependencies.reset_dependencies()
