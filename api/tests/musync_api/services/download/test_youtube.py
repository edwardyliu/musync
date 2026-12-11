from __future__ import annotations

import socket
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from musync_api import exceptions, models
from musync_api.services.download import utils as dl_utils
from musync_api.services.download.youtube import (
    YouTubeDownloadProvider,
    _format_yt_date,
    is_safe_public_url,
    parse_media_title_artist,
)


class TestYouTubeDownloadProvider:
    def test_safe_public_url_blocks_private_and_allows_public(self):
        assert not is_safe_public_url("file:///etc/passwd")
        assert not is_safe_public_url("http://127.0.0.1:8000/health")
        assert not is_safe_public_url("http://localhost:4533/")
        assert not is_safe_public_url("http://host.local/test")
        assert not is_safe_public_url("http://192.168.1.50/admin")
        assert not is_safe_public_url("http://169.254.169.254/latest/meta-data/")
        assert is_safe_public_url("https://8.8.8.8/audio.mp3")

        with patch(
            "musync_api.services.download.youtube.socket.getaddrinfo",
            return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))],
        ):
            assert is_safe_public_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ")

        with patch(
            "musync_api.services.download.youtube.socket.getaddrinfo",
            return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.5", 443))],
        ):
            assert not is_safe_public_url("https://internal.corp/audio.mp3")

        with patch(
            "musync_api.services.download.youtube.socket.getaddrinfo",
            side_effect=socket.gaierror("dns fail"),
        ):
            assert not is_safe_public_url("https://nonexistent.invalid/audio.mp3")

    def test_date_formatting_and_title_artist_parsing(self):
        assert _format_yt_date("20240519") == "2024-05-19"
        assert _format_yt_date("2024-05-19") == "2024-05-19"
        assert _format_yt_date(None, 2021) == "2021"
        assert _format_yt_date("not-a-date", None) is None

        artist, title = parse_media_title_artist(
            "Daft Punk - Instant Crush (Official Video) [HD]", "DaftPunkVEVO"
        )
        assert artist == "Daft Punk"
        assert title == "Instant Crush"

        artist2, title2 = parse_media_title_artist("Reckoner (Official Audio)", "Radiohead - Topic")
        assert artist2 == "Radiohead"
        assert title2 == "Reckoner"

    def test_error_handler_and_match_scoring(self):
        provider = YouTubeDownloadProvider()
        assert provider.name == "yt-dlp"
        assert "403" in str(provider._error_handler(RuntimeError("HTTP Error 403: Forbidden")))
        assert "Network error" in str(provider._error_handler(RuntimeError("HTTP Error 500")))
        assert "unavailable" in str(provider._error_handler(RuntimeError("Unable to download video")))
        assert "ffmpeg missing" in str(provider._error_handler(RuntimeError("ffmpeg missing")))

        high = provider._calculate_match_score(
            "Muse - Starlight (Official Music Video)", "Muse", "Starlight", "Muse"
        )
        low = provider._calculate_match_score(
            "Random Cooking Vlog", "Chef Channel", "Starlight", "Muse"
        )
        assert high > 0.75
        assert low < 0.3

    def test_search_and_search_by_track_mocked(self):
        provider = YouTubeDownloadProvider()
        fake_ydl = MagicMock()
        fake_ydl.__enter__.return_value = fake_ydl
        fake_ydl.extract_info.return_value = {
            "entries": [
                None,
                {"title": "Missing ID"},
                {
                    "id": "dQw4w9WgXcQ",
                    "title": "Muse - Starlight (Official Video)",
                    "channel": "Muse",
                    "duration": 240,
                    "view_count": 5000000,
                    "upload_date": "20100101",
                },
            ]
        }

        with patch("musync_api.services.download.youtube.yt_dlp.YoutubeDL", return_value=fake_ydl):
            results = provider.search("Muse Starlight", limit=5)
            assert len(results) == 1
            assert results[0].id == "dQw4w9WgXcQ"
            assert results[0].release_date == "2010-01-01"

            track = models.MediaTrack(
                id="1",
                name="Starlight",
                artists=[models.MediaArtist(id="10", name="Muse")],
                album=models.MediaAlbum(id="20", name="Black Holes"),
            )
            matched = provider.search_by_track(track, limit=5)
            assert len(matched) == 1
            assert matched[0].confidence > 0.7

        fake_ydl.extract_info.side_effect = RuntimeError("HTTP Error 503")
        with patch("musync_api.services.download.youtube.yt_dlp.YoutubeDL", return_value=fake_ydl):
            with pytest.raises(exceptions.YouTubeException):
                provider.search("fail")

    def test_inspect_url_and_download_mocked(self, tmp_path: Path):
        provider = YouTubeDownloadProvider()
        assert provider.normalize_source_url("dQw4w9WgXcQ") == "https://www.youtube.com/watch?v=dQw4w9WgXcQ"

        with pytest.raises(exceptions.ValidationException):
            provider.inspect_url("http://127.0.0.1:8000/secret")

        fake_ydl = MagicMock()
        fake_ydl.__enter__.return_value = fake_ydl
        fake_ydl.extract_info.return_value = {
            "id": "dQw4w9WgXcQ",
            "track": "Starlight",
            "artist": "Muse",
            "album": "Black Holes",
            "album_artist": "Muse",
            "track_number": 2,
            "categories": ["Music"],
            "release_date": "20060703",
            "duration": 240,
            "webpage_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "thumbnail": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        }

        with (
            patch.object(provider, "validate_source", return_value=True),
            patch("musync_api.services.download.youtube.yt_dlp.YoutubeDL", return_value=fake_ydl),
        ):
            candidate = provider.inspect_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
            assert candidate.title == "Starlight"
            assert candidate.album == "Black Holes"
            assert candidate.genre == "Music"
            assert candidate.track_number == 2
            assert candidate.release_date == "2006-07-03"

        # Invalid source download returns failed DownloadArtifact
        bad_art = provider.download("http://127.0.0.1/bad", tmp_path.as_posix(), "bad")
        assert bad_art.success is False

        # Successful download creating target mp3
        def _fake_extract(url, download=True):
            (tmp_path / "Starlight.mp3").write_bytes(b"MP3DATA")
            return {"id": "dQw4w9WgXcQ", "title": "Starlight", "duration": 240}

        fake_ydl.extract_info.side_effect = _fake_extract
        with (
            patch.object(provider, "validate_source", return_value=True),
            patch("musync_api.services.download.youtube.yt_dlp.YoutubeDL", return_value=fake_ydl),
        ):
            artifact = provider.download("dQw4w9WgXcQ", tmp_path.as_posix(), "Starlight", "192")
            assert artifact.success is True
            assert artifact.size == 7
            assert artifact.hash == dl_utils.get_hash_digest((tmp_path / "Starlight.mp3").as_posix())

        # Missing output file returns DownloadArtifact(success=False)
        fake_ydl.extract_info.side_effect = lambda url, download=True: {"id": "missing"}
        with (
            patch.object(provider, "validate_source", return_value=True),
            patch("musync_api.services.download.youtube.yt_dlp.YoutubeDL", return_value=fake_ydl),
        ):
            missing_art = provider.download("dQw4w9WgXcQ", tmp_path.as_posix(), "NonExistent", "192")
            assert missing_art.success is False
