from __future__ import annotations

import ipaddress
import logging
import os
import re
import socket
from collections.abc import Callable
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import yt_dlp

from musync_api import exceptions, models
from musync_api.services.download import base, utils

YOUTUBE_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{11}$")
MAX_DOWNLOAD_BYTES = 500 * 1024 * 1024  # 500 MB safety cap for homelab disk protection

_NOISY_TITLE_TOKENS = (
    "(",
    ")",
    "[",
    "]",
    "【",
    "】",
    "official music video",
    "official lyric video",
    "official audio",
    "official video",
    "official mv",
    "music video",
    "lyric video",
    "lyrics",
    "audio",
    "video",
    "mv",
    "hd",
    "4k",
    "8k",
    "現場版",
)


_VIDEO_NOISE_RE = re.compile(
    r"\s*[\(\[【]\s*(?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|mv)|"
    r"lyric\s*video|lyrics?|audio|mv|hd|4k|8k|remastered(?:\s*\d{4})?)\s*[\)\]】]",
    re.IGNORECASE,
)


def _format_yt_date(raw_date: Any | None, fallback_year: Any | None = None) -> str | None:
    """Normalize yt-dlp YYYYMMDD dates or integer years to ISO YYYY-MM-DD / YYYY."""
    if isinstance(raw_date, str):
        cleaned = raw_date.strip()
        if re.fullmatch(r"\d{8}", cleaned):
            return f"{cleaned[:4]}-{cleaned[4:6]}-{cleaned[6:8]}"
        if re.fullmatch(r"\d{4}(-\d{2}(-\d{2})?)?", cleaned):
            return cleaned
    if isinstance(fallback_year, int) and 1900 <= fallback_year <= 2100:
        return str(fallback_year)
    return None


def parse_media_title_artist(raw_title: str, fallback_artist: str) -> tuple[str, str]:
    """Extract clean (artist, title) from YouTube titles like 'Artist - Song (Official Video)'."""
    cleaned = _VIDEO_NOISE_RE.sub("", (raw_title or "")).strip()
    fallback_clean = (fallback_artist or "").strip()
    # Strip trailing ' - Topic' added by YouTube auto-generated artist channels
    if fallback_clean.endswith(" - Topic"):
        fallback_clean = fallback_clean[: -len(" - Topic")].strip()

    for sep in (" - ", " – ", " — "):
        if sep in cleaned:
            left, right = cleaned.split(sep, 1)
            left, right = left.strip(), right.strip()
            if left and right:
                return left, right

    return fallback_clean, cleaned or raw_title


def is_safe_public_url(url: str) -> bool:
    """Reject non-HTTP(S) schemes and private/loopback/link-local hosts (SSRF protection)."""
    try:
        parsed = urlparse(url)
    except ValueError:
        return False

    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return False

    host = parsed.hostname.strip().lower()
    if host in ("localhost", "localhost.localdomain") or host.endswith(".local"):
        return False

    # If hostname is a literal IP address, verify it is globally routable.
    try:
        ip = ipaddress.ip_address(host)
        return ip.is_global
    except ValueError:
        pass

    # Resolve DNS and block any private/loopback/reserved targets.
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror:
        return False

    for info in infos:
        resolved_ip = ipaddress.ip_address(info[4][0])
        if not resolved_ip.is_global:
            return False

    return bool(infos)


class YouTubeDownloadProvider(base.DownloadProvider):
    """Media search, URL inspection, and audio extraction provider powered by yt-dlp."""

    @property
    def name(self) -> str:
        return "yt-dlp"

    def __init__(
        self,
        target_format: str = "mp3",
        user_agent: str | None = None,
    ) -> None:
        self.logger = logging.getLogger("YouTubeDownloadProvider")
        self.target_format = target_format
        self.user_agent = user_agent or (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        )

    @staticmethod
    def _calculate_similarity_score(left: str, right: str) -> float:
        return SequenceMatcher(None, left.lower().strip(), right.lower().strip()).ratio()

    def _calculate_match_score(
        self,
        youtube_title: str,
        youtube_channel: str,
        track_name: str,
        artist: str,
    ) -> float:
        """Score how well a YouTube candidate matches a catalog track and artist."""
        clean_title = youtube_title.lower()
        clean_channel = youtube_channel.lower()
        clean_track = track_name.lower()
        clean_artist = artist.lower()

        for token in _NOISY_TITLE_TOKENS:
            clean_title = clean_title.replace(token, "").strip()

        artist_found = bool(clean_artist) and (
            clean_artist in clean_title or clean_artist in clean_channel
        )
        title_similarity = self._calculate_similarity_score(clean_title, clean_track)
        if clean_track and clean_track in clean_title:
            title_similarity = max(title_similarity, 0.8)

        artist_similarity = (
            max(
                self._calculate_similarity_score(clean_channel, clean_artist),
                self._calculate_similarity_score(clean_title, clean_artist),
            )
            if clean_artist
            else 0.5
        )

        if clean_artist and not artist_found and artist_similarity < 0.5:
            score = title_similarity * 0.4
        else:
            score = (
                (title_similarity * 0.5)
                + (artist_similarity * 0.35)
                + (0.15 if artist_found else 0.0)
            )
        return min(score, 1.0)

    def _error_handler(self, exception: Exception) -> exceptions.YouTubeException:
        error_message = str(exception)
        self.logger.error("yt-dlp error: %s", error_message)

        if "403" in error_message or "Forbidden" in error_message:
            diagnosis = (
                "Upstream returned HTTP 403 Forbidden. Try again later or upgrade yt-dlp."
            )
        elif "HTTP Error" in error_message:
            diagnosis = f"Network error from media host: {error_message}"
        elif "unable to download" in error_message.lower():
            diagnosis = (
                "Download failed; the media may be unavailable, private, or region-locked."
            )
        else:
            diagnosis = f"Unexpected yt-dlp error: {error_message}"

        self.logger.error("yt-dlp diagnosis: %s", diagnosis)
        return exceptions.YouTubeException(diagnosis)

    def _extract_search_candidates(
        self,
        search_query: str,
        limit: int,
        scorer: Callable[[str, str], float],
    ) -> list[models.DownloadCandidate]:
        """Shared YouTube flat-search helper used by both free-text and catalog-track search."""
        self.logger.info("Searching YouTube via yt-dlp: %s (limit=%d)", search_query, limit)
        try:
            with yt_dlp.YoutubeDL(
                {
                    "quiet": True,
                    "no_warnings": True,
                    "extract_flat": True,
                    "user_agent": self.user_agent,
                }
            ) as ydl:
                info = ydl.extract_info(f"ytsearch{limit}:{search_query}", download=False)
                entries = (info or {}).get("entries") or []

                candidates: list[models.DownloadCandidate] = []
                for entry in entries:
                    if not isinstance(entry, dict):
                        continue
                    video_id = str(entry.get("id") or "")
                    if not video_id:
                        continue
                    video_title = str(entry.get("title") or "")
                    channel = str(entry.get("channel") or entry.get("uploader") or "")
                    parsed_artist, parsed_title = parse_media_title_artist(video_title, channel)
                    duration_seconds = entry.get("duration") or 0
                    duration_ms = int(duration_seconds * 1000)
                    thumbnail = (
                        entry.get("thumbnail")
                        or f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
                    )
                    upload_date = entry.get("upload_date")
                    score = scorer(video_title, channel)

                    candidates.append(
                        models.DownloadCandidate(
                            id=video_id,
                            title=video_title,
                            artist=parsed_artist or channel,
                            duration_ms=duration_ms,
                            confidence=round(score, 3),
                            url=f"https://www.youtube.com/watch?v={video_id}",
                            view_count=entry.get("view_count"),
                            upload_date=upload_date,
                            thumbnail=thumbnail,
                            description=entry.get("description"),
                            extractor="youtube",
                            album=entry.get("album") or None,
                            album_artist=parsed_artist or channel or None,
                            release_date=_format_yt_date(
                                entry.get("release_date") or upload_date,
                                entry.get("release_year"),
                            ),
                            track_number=entry.get("track_number")
                            if isinstance(entry.get("track_number"), int)
                            else None,
                            genre=entry.get("genre") or None,
                        )
                    )

                candidates.sort(key=lambda item: item.confidence, reverse=True)
                return candidates
        except Exception as exc:
            raise self._error_handler(exc) from exc

    def search(self, query: str, limit: int = 10) -> list[models.DownloadCandidate]:
        """Search YouTube for videos, music, or podcast episodes."""
        return self._extract_search_candidates(
            search_query=query,
            limit=limit,
            scorer=lambda title, _channel: self._calculate_similarity_score(title, query),
        )

    def search_by_track(
        self,
        track: models.MediaTrack,
        limit: int = 10,
    ) -> list[models.DownloadCandidate]:
        """Search YouTube for ranked candidates matching a catalog track."""
        primary_artist = track.artists[0].name if track.artists else ""
        parts = [primary_artist, track.name]
        if track.album and track.album.name:
            parts.append(track.album.name)
        parts.append("official audio")
        query = " ".join(part for part in parts if part).strip()

        return self._extract_search_candidates(
            search_query=query,
            limit=limit,
            scorer=lambda title, channel: self._calculate_match_score(
                title, channel, track.name, primary_artist
            ),
        )

    def inspect_url(self, source_url: str) -> models.DownloadCandidate:
        """Inspect any yt-dlp-supported URL (YouTube, SoundCloud, Bandcamp, podcast audio)."""
        normalized_url = self.normalize_source_url(source_url)
        if not self.validate_source(normalized_url):
            raise exceptions.ValidationException("Unsupported or unsafe media URL")

        try:
            with yt_dlp.YoutubeDL(
                {
                    "quiet": True,
                    "no_warnings": True,
                    "noplaylist": True,
                    "user_agent": self.user_agent,
                }
            ) as ydl:
                info = ydl.extract_info(normalized_url, download=False)
                if not isinstance(info, dict):
                    raise exceptions.YouTubeException("Unable to inspect media URL")

                media_id = str(info.get("id") or "url")
                duration_ms = int((info.get("duration") or 0) * 1000)
                raw_title = str(info.get("track") or info.get("title") or "Untitled Audio")
                fallback_artist = str(
                    info.get("artist")
                    or info.get("creator")
                    or info.get("channel")
                    or info.get("uploader")
                    or ""
                )
                parsed_artist, parsed_title = (
                    (fallback_artist, raw_title)
                    if info.get("track") and info.get("artist")
                    else parse_media_title_artist(raw_title, fallback_artist)
                )
                album = (
                    info.get("album")
                    or info.get("series")
                    or info.get("playlist_title")
                    or None
                )
                album_artist = (
                    info.get("album_artist")
                    or parsed_artist
                    or fallback_artist
                    or None
                )
                categories = info.get("categories")
                fallback_genre = (
                    categories[0]
                    if isinstance(categories, list) and categories and isinstance(categories[0], str)
                    else None
                )
                genre = info.get("genre") or fallback_genre
                release_date = _format_yt_date(
                    info.get("release_date") or info.get("upload_date"),
                    info.get("release_year"),
                )

                return models.DownloadCandidate(
                    id=media_id,
                    title=parsed_title or raw_title,
                    artist=parsed_artist or fallback_artist or "Unknown Artist",
                    duration_ms=duration_ms,
                    confidence=1.0,
                    url=str(info.get("webpage_url") or normalized_url),
                    view_count=info.get("view_count"),
                    upload_date=info.get("upload_date"),
                    thumbnail=info.get("thumbnail"),
                    description=info.get("description"),
                    extractor=info.get("extractor_key") or info.get("extractor"),
                    album=str(album) if album else None,
                    album_artist=str(album_artist) if album_artist else None,
                    release_date=release_date,
                    track_number=info.get("track_number")
                    if isinstance(info.get("track_number"), int)
                    else None,
                    genre=str(genre) if genre else None,
                )
        except exceptions.MuSyncException:
            raise
        except Exception as exc:
            raise self._error_handler(exc) from exc

    @staticmethod
    def normalize_source_url(source_url: str) -> str:
        """Accept either a bare 11-char YouTube ID or a full HTTP(S) URL."""
        cleaned = (source_url or "").strip()
        if YOUTUBE_ID_PATTERN.match(cleaned):
            return f"https://www.youtube.com/watch?v={cleaned}"
        return cleaned

    def validate_source(self, source_url: str) -> bool:
        """Validate a YouTube video ID or publicly routable HTTP(S) URL."""
        normalized = self.normalize_source_url(source_url)
        return is_safe_public_url(normalized)

    def download(
        self,
        source_url: str,
        target_dir: str,
        audio_name: str,
        audio_quality: models.DownloadQuality = "192",
    ) -> models.DownloadArtifact:
        """Download audio from any validated yt-dlp-supported URL and convert to MP3."""
        normalized_url = self.normalize_source_url(source_url)
        try:
            if not self.validate_source(normalized_url):
                return models.DownloadArtifact(
                    success=False,
                    error_message="Unsupported or unsafe media URL.",
                )

            resolved_dir = Path(target_dir).resolve()
            target_path = resolved_dir / f"{audio_name}.{self.target_format}"
            target_basepath = target_path.with_suffix("").as_posix()
            self.logger.info("Downloading media %s -> %s", normalized_url, target_path)

            ydl_opts: dict[str, Any] = {
                "format": "bestaudio[ext=m4a]/bestaudio/best[height<=720]/best",
                "user_agent": self.user_agent,
                "max_filesize": MAX_DOWNLOAD_BYTES,
                "retries": 5,
                "fragment_retries": 5,
                "file_access_retries": 3,
                "postprocessors": [
                    {
                        "key": "FFmpegExtractAudio",
                        "preferredcodec": self.target_format,
                        "preferredquality": str(audio_quality),
                        "nopostoverwrites": False,
                    }
                ],
                "postprocessor_args": {
                    "ffmpeg": [
                        "-af",
                        "aresample=44100",
                        "-ac",
                        "2",
                    ]
                },
                "outtmpl": target_basepath,
                "fixup": "never",
                "quiet": True,
                "no_warnings": True,
                "noplaylist": True,
            }

            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(normalized_url, download=True) or {}

                actual_path: Path | None = None
                if target_path.exists():
                    actual_path = target_path
                else:
                    for ext in (self.target_format, "m4a", "webm", "opus"):
                        candidate = Path(f"{target_basepath}.{ext}")
                        if candidate.exists():
                            actual_path = candidate
                            break

                if actual_path is None:
                    raise FileNotFoundError(f"Downloaded audio file not found in {resolved_dir}")

                file_size = os.path.getsize(actual_path)
                return models.DownloadArtifact(
                    success=True,
                    id=str(info.get("id") or ""),
                    metadata={
                        "title": info.get("title"),
                        "channel": info.get("channel"),
                        "uploader": info.get("uploader"),
                        "release_date": info.get("release_date"),
                        "url": info.get("webpage_url") or normalized_url,
                    },
                    path=actual_path.as_posix(),
                    size=file_size,
                    hash=utils.get_hash_digest(actual_path.as_posix()),
                    bitrate=int(audio_quality),
                    duration_ms=int((info.get("duration") or 0) * 1000),
                )
        except Exception as exc:
            error = self._error_handler(exc)
            return models.DownloadArtifact(
                success=False,
                error_message=str(error),
            )


__all__ = [
    "YouTubeDownloadProvider",
    "is_safe_public_url",
]
