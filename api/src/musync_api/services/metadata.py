from __future__ import annotations

import logging
from urllib.parse import urlparse

import requests
from mutagen.id3 import APIC, TALB, TCON, TDRC, TIT2, TPE1, TPE2, TRCK
from mutagen.mp3 import MP3

from musync_api import exceptions, models

MAX_ARTWORK_BYTES = 5 * 1024 * 1024  # 5 MB

# Strict HTTPS host allowlist to prevent SSRF when embedding user-supplied cover art URLs.
ALLOWED_ARTWORK_HOST_SUFFIXES = (
    ".mzstatic.com",
    ".ytimg.com",
    "img.youtube.com",
    "lh3.googleusercontent.com",
    "coverartarchive.org",
    ".archive.org",
)


def is_allowed_artwork_url(url: str) -> bool:
    """Allow only HTTPS artwork URLs from vetted music/video CDN domains."""
    try:
        parsed = urlparse(url)
    except ValueError:
        return False

    if parsed.scheme != "https" or not parsed.hostname:
        return False

    host = parsed.hostname.lower()
    for suffix in ALLOWED_ARTWORK_HOST_SUFFIXES:
        if suffix.startswith("."):
            if host.endswith(suffix):
                return True
        elif host == suffix:
            return True
    return False


class MutagenWrapper:
    """Applies ID3v2.3 tags and optional embedded cover art to downloaded MP3 files."""

    def __init__(self, timeout: int = 10, user_agent: str | None = None) -> None:
        self.logger = logging.getLogger("MutagenWrapper")
        self.timeout = timeout
        self.user_agent = user_agent or "MuSync/1.0 (self-hosted music organizer)"

    def download_image(self, image_url: str) -> tuple[bytes, str] | None:
        """Download cover art from an allowlisted HTTPS URL with strict size & MIME checks."""
        if not is_allowed_artwork_url(image_url):
            self.logger.warning("Skipping artwork from non-allowlisted URL: %s", image_url)
            return None

        try:
            with requests.get(
                image_url,
                timeout=self.timeout,
                stream=True,
                allow_redirects=False,
                headers={"User-Agent": self.user_agent},
            ) as response:
                if response.status_code != 200:
                    self.logger.warning(
                        "Failed to download artwork (%s): HTTP %d",
                        image_url,
                        response.status_code,
                    )
                    return None

                content_type = response.headers.get("Content-Type", "image/jpeg").split(";")[0].strip().lower()
                if not content_type.startswith("image/"):
                    self.logger.warning("Rejected non-image artwork Content-Type: %s", content_type)
                    return None

                chunks = []
                total_bytes = 0
                for chunk in response.iter_content(chunk_size=32768):
                    total_bytes += len(chunk)
                    if total_bytes > MAX_ARTWORK_BYTES:
                        self.logger.warning("Artwork exceeded %d byte limit; skipping.", MAX_ARTWORK_BYTES)
                        return None
                    chunks.append(chunk)

                return b"".join(chunks), content_type
        except requests.RequestException as exc:
            self.logger.warning("Failed to download artwork from %s: %s", image_url, exc)
            return None

    def apply(
        self,
        artifact: models.DownloadArtifact,
        metadata: models.TrackMetadataInput,
    ) -> None:
        """Apply ID3 tags and cover art to an MP3 artifact."""
        if not artifact.path:
            raise ValueError("Artifact path is required to apply metadata.")

        self.logger.info("Applying ID3 metadata to %s", artifact.path)
        try:
            audio = MP3(artifact.path)
            if audio.tags is None:
                audio.add_tags()

            audio.tags["TIT2"] = TIT2(encoding=3, text=metadata.name)

            cleaned_artists = [a.strip() for a in metadata.artists if a and a.strip()]
            if cleaned_artists:
                audio.tags["TPE1"] = TPE1(encoding=3, text=", ".join(cleaned_artists))

            # Set Album Artist (TPE2) so Navidrome groups multi-artist albums cleanly.
            album_artist = (
                metadata.album_artist.strip()
                if metadata.album_artist and metadata.album_artist.strip()
                else (cleaned_artists[0] if cleaned_artists else None)
            )
            if album_artist:
                audio.tags["TPE2"] = TPE2(encoding=3, text=album_artist)

            if metadata.album and metadata.album.strip():
                audio.tags["TALB"] = TALB(encoding=3, text=metadata.album.strip())

            if metadata.track_number is not None:
                audio.tags["TRCK"] = TRCK(encoding=3, text=str(metadata.track_number))

            if metadata.release_date and metadata.release_date.strip():
                audio.tags["TDRC"] = TDRC(encoding=3, text=metadata.release_date.strip())

            genre = metadata.genre.strip() if metadata.genre else None
            if metadata.category == "podcast" and not genre:
                genre = "Podcast"
            if genre:
                audio.tags["TCON"] = TCON(encoding=3, text=genre)

            if metadata.artwork_url:
                artwork = self.download_image(metadata.artwork_url)
                if artwork:
                    image_bytes, mime_type = artwork
                    audio.tags.delall("APIC")
                    audio.tags.add(
                        APIC(
                            encoding=3,
                            mime=mime_type,
                            type=3,  # Front cover
                            desc="Cover",
                            data=image_bytes,
                        )
                    )

            audio.save(v2_version=3)
            self.logger.info("Applied metadata successfully to %s", artifact.path)
        except Exception as exc:
            raise exceptions.MutagenException(f"Failed to tag MP3 file: {exc}") from exc


__all__ = [
    "MutagenWrapper",
    "is_allowed_artwork_url",
]
