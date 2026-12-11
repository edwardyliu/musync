from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class DownloadCandidate(BaseModel):
    id: str
    title: str
    artist: str
    duration_ms: int
    confidence: float
    url: str
    view_count: int | None = None
    upload_date: str | None = None
    thumbnail: str | None = None
    description: str | None = None
    extractor: str | None = None
    album: str | None = None
    album_artist: str | None = None
    release_date: str | None = None
    track_number: int | None = None
    genre: str | None = None


class DownloadArtifact(BaseModel):
    success: bool
    id: str | None = None
    metadata: dict[str, Any] | None = None
    path: str | None = None
    size: int | None = None
    hash: str | None = None
    bitrate: int | None = None
    duration_ms: int | None = None
    error_message: str | None = None


DownloadQuality = Literal["128", "160", "192", "256", "320"]
MediaCategory = Literal["music", "podcast"]
LibraryScope = Literal["personal", "shared"]


class TrackMetadataInput(BaseModel):
    """Normalized metadata written to ID3 tags and used for Navidrome organization."""

    name: str = Field(..., min_length=1, max_length=255)
    artists: list[str] = Field(default_factory=list, max_length=20)
    album_artist: str | None = Field(default=None, max_length=255)
    album: str | None = Field(default=None, max_length=255)
    track_number: int | None = Field(default=None, ge=1, le=9999)
    release_date: str | None = Field(default=None, max_length=32)
    genre: str | None = Field(default=None, max_length=128)
    artwork_url: str | None = Field(default=None, max_length=1024)
    category: MediaCategory = "music"


class DownloadRequest(BaseModel):
    source_url: str = Field(..., min_length=4, max_length=1024)
    metadata: TrackMetadataInput
    quality: DownloadQuality = "192"
    force: bool = False
    library_scope: LibraryScope = "personal"
    auto_scan: bool = True


class DownloadResponse(BaseModel):
    success: bool
    message: str | None = None
    relative_path: str | None = None
    scan_triggered: bool = False


class DownloadHistoryEntry(BaseModel):
    id: int
    username: str
    title: str
    artist: str
    album: str | None = None
    category: MediaCategory
    library_scope: LibraryScope
    quality: str
    source_url: str
    relative_path: str | None = None
    status: Literal["success", "failure"]
    message: str | None = None
    created_at: str


__all__ = [
    "DownloadArtifact",
    "DownloadCandidate",
    "DownloadHistoryEntry",
    "DownloadQuality",
    "DownloadRequest",
    "DownloadResponse",
    "LibraryScope",
    "MediaCategory",
    "TrackMetadataInput",
]
