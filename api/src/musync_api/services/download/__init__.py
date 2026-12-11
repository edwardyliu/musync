from __future__ import annotations

from musync_api.services.download.base import DownloadProvider
from musync_api.services.download.youtube import YouTubeDownloadProvider

__all__ = [
    "DownloadProvider",
    "YouTubeDownloadProvider",
]
