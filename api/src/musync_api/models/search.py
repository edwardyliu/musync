from __future__ import annotations

from pydantic import BaseModel

from musync_api.models.catalog import CatalogItem
from musync_api.models.download import DownloadCandidate


class CatalogSearchResponse(BaseModel):
    items: list[CatalogItem]


class YouTubeSearchResponse(BaseModel):
    candidates: list[DownloadCandidate]


__all__ = [
    "CatalogSearchResponse",
    "YouTubeSearchResponse",
]
