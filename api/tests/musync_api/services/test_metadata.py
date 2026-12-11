from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
import requests

from musync_api import exceptions, models
from musync_api.services.metadata import MAX_ARTWORK_BYTES, MutagenWrapper, is_allowed_artwork_url


class TestMutagenWrapper:
    def test_artwork_allowlist_blocks_ssrf(self):
        assert is_allowed_artwork_url("https://is1-ssl.mzstatic.com/image/thumb/600x600bb.jpg")
        assert is_allowed_artwork_url("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg")
        assert is_allowed_artwork_url("https://coverartarchive.org/release/123/front.jpg")
        assert not is_allowed_artwork_url("http://is1-ssl.mzstatic.com/image.jpg")
        assert not is_allowed_artwork_url("http://127.0.0.1:4533/rest/ping.view")
        assert not is_allowed_artwork_url("https://192.168.1.10/secret.png")
        assert not is_allowed_artwork_url("https://evil.example/is1-ssl.mzstatic.com.jpg")

    def test_download_image_success_and_guards(self):
        wrapper = MutagenWrapper()
        assert wrapper.download_image("http://127.0.0.1:8080/internal") is None

        # Valid JPEG image
        ok_resp = MagicMock(status_code=200, headers={"Content-Type": "image/jpeg; charset=binary"})
        ok_resp.__enter__.return_value = ok_resp
        ok_resp.iter_content.return_value = [b"\xff\xd8\xff", b"\xd9"]
        with patch("musync_api.services.metadata.requests.get", return_value=ok_resp):
            result = wrapper.download_image("https://i.ytimg.com/vi/abc/hqdefault.jpg")
            assert result == (b"\xff\xd8\xff\xd9", "image/jpeg")

        # Non-200 status returns None
        not_found = MagicMock(status_code=404, headers={"Content-Type": "image/jpeg"})
        not_found.__enter__.return_value = not_found
        with patch("musync_api.services.metadata.requests.get", return_value=not_found):
            assert wrapper.download_image("https://i.ytimg.com/vi/abc/missing.jpg") is None

        # Non-image Content-Type rejected
        html_resp = MagicMock(status_code=200, headers={"Content-Type": "text/html"})
        html_resp.__enter__.return_value = html_resp
        with patch("musync_api.services.metadata.requests.get", return_value=html_resp):
            assert wrapper.download_image("https://i.ytimg.com/vi/abc/page.html") is None

        # Oversized artwork rejected (> 5 MB)
        big_resp = MagicMock(status_code=200, headers={"Content-Type": "image/png"})
        big_resp.__enter__.return_value = big_resp
        big_resp.iter_content.return_value = [b"x" * (MAX_ARTWORK_BYTES + 1)]
        with patch("musync_api.services.metadata.requests.get", return_value=big_resp):
            assert wrapper.download_image("https://i.ytimg.com/vi/abc/huge.png") is None

        # Network exception handled gracefully
        with patch(
            "musync_api.services.metadata.requests.get",
            side_effect=requests.Timeout("timed out"),
        ):
            assert wrapper.download_image("https://i.ytimg.com/vi/abc/timeout.jpg") is None

    def test_apply_writes_all_id3_tags_and_podcast_defaults(self, tmp_path: Path):
        wrapper = MutagenWrapper()

        with pytest.raises(ValueError):
            wrapper.apply(
                models.DownloadArtifact(success=True, path=None),
                models.TrackMetadataInput(name="No Path"),
            )

        fake_tags = MagicMock()
        stored_frames = {}
        fake_tags.__setitem__.side_effect = stored_frames.__setitem__
        fake_audio = MagicMock()
        fake_audio.tags = None

        def _add_tags():
            fake_audio.tags = fake_tags

        fake_audio.add_tags.side_effect = _add_tags

        with (
            patch("musync_api.services.metadata.MP3", return_value=fake_audio),
            patch.object(wrapper, "download_image", return_value=(b"IMG", "image/jpeg")),
        ):
            wrapper.apply(
                models.DownloadArtifact(success=True, path=(tmp_path / "song.mp3").as_posix()),
                models.TrackMetadataInput(
                    name="Starlight",
                    artists=["Muse", "Guest"],
                    album_artist="Muse",
                    album="Black Holes",
                    track_number=2,
                    release_date="2006-07-03",
                    genre="Alternative",
                    artwork_url="https://is1-ssl.mzstatic.com/art/600x600bb.jpg",
                    category="music",
                ),
            )

        assert set(stored_frames.keys()) == {"TIT2", "TPE1", "TPE2", "TALB", "TRCK", "TDRC", "TCON"}
        fake_tags.delall.assert_called_once_with("APIC")
        fake_tags.add.assert_called_once()
        fake_audio.save.assert_called_once_with(v2_version=3)

        # Podcast automatically receives TCON="Podcast" when genre is omitted
        stored_frames.clear()
        with patch("musync_api.services.metadata.MP3", return_value=fake_audio):
            wrapper.apply(
                models.DownloadArtifact(success=True, path=(tmp_path / "pod.mp3").as_posix()),
                models.TrackMetadataInput(
                    name="Ep 1",
                    artists=["Host"],
                    album="Tech Show",
                    category="podcast",
                ),
            )
        assert str(stored_frames["TCON"]) == "Podcast"
        assert str(stored_frames["TPE2"]) == "Host"

        # Mutagen error wrapped in MutagenException
        with patch("musync_api.services.metadata.MP3", side_effect=RuntimeError("corrupt mp3")):
            with pytest.raises(exceptions.MutagenException):
                wrapper.apply(
                    models.DownloadArtifact(success=True, path=(tmp_path / "bad.mp3").as_posix()),
                    models.TrackMetadataInput(name="Bad"),
                )
