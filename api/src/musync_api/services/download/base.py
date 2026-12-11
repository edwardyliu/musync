from __future__ import annotations

from abc import ABC, abstractmethod

from musync_api import models


class DownloadProvider(ABC):
    """Abstract base class for audio download providers."""

    @property
    @abstractmethod
    def name(self) -> str:
        """Provider identifier (e.g. 'youtube')."""

    @abstractmethod
    def search(self, query: str, limit: int = 10) -> list[models.DownloadCandidate]:
        """Search provider using a text query."""

    @abstractmethod
    def search_by_track(
        self, track: models.MediaTrack, limit: int = 10
    ) -> list[models.DownloadCandidate]:
        """Search provider for candidates matching a catalog track."""

    @abstractmethod
    def download(
        self,
        source_url: str,
        target_dir: str,
        audio_name: str,
        audio_quality: models.DownloadQuality = "192",
    ) -> models.DownloadArtifact:
        """Download and transcode audio into target_dir."""

    def validate_source(self, source_url: str) -> bool:
        """Validate whether a source URL or identifier is safe and supported."""
        return bool(source_url)


__all__ = [
    "DownloadProvider",
]
