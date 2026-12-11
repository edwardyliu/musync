from __future__ import annotations

from musync_api.services.auth import AuthService
from musync_api.services.catalog import ITunesCatalogService
from musync_api.services.download import DownloadProvider, YouTubeDownloadProvider
from musync_api.services.metadata import MutagenWrapper
from musync_api.services.navidrome import NavidromeService

__all__ = [
    "AuthService",
    "DownloadProvider",
    "ITunesCatalogService",
    "MutagenWrapper",
    "NavidromeService",
    "YouTubeDownloadProvider",
]
