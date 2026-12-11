from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class MediaImage(BaseModel):
    url: str
    height: int | None = None
    width: int | None = None


class MediaArtist(BaseModel):
    type: Literal["artist"] = "artist"
    id: str
    name: str
    images: list[MediaImage] = Field(default_factory=list)
    genres: list[str] = Field(default_factory=list)


class MediaAlbum(BaseModel):
    type: Literal["album"] = "album"
    album_type: Literal["album", "single", "compilation"] = "album"
    id: str
    name: str
    images: list[MediaImage] = Field(default_factory=list)
    artists: list[MediaArtist] = Field(default_factory=list)
    release_date: str | None = None
    total_tracks: int | None = None
    genre: str | None = None


class MediaTrack(BaseModel):
    type: Literal["track"] = "track"
    id: str
    name: str
    images: list[MediaImage] = Field(default_factory=list)
    artists: list[MediaArtist] = Field(default_factory=list)
    album: MediaAlbum | None = None
    track_number: int | None = None
    duration_ms: int | None = None
    release_date: str | None = None
    genre: str | None = None
    preview_url: str | None = None


class MediaPodcast(BaseModel):
    type: Literal["podcast"] = "podcast"
    id: str
    name: str
    author: str | None = None
    images: list[MediaImage] = Field(default_factory=list)
    genres: list[str] = Field(default_factory=list)
    feed_url: str | None = None
    episode_count: int | None = None


CatalogItem = MediaTrack | MediaAlbum | MediaArtist | MediaPodcast
CatalogSearchType = Literal["track", "album", "artist", "podcast"]

CATALOG_SEARCH_TYPES: tuple[CatalogSearchType, ...] = (
    "track",
    "album",
    "artist",
    "podcast",
)

__all__ = [
    "CATALOG_SEARCH_TYPES",
    "CatalogItem",
    "CatalogSearchType",
    "MediaAlbum",
    "MediaArtist",
    "MediaImage",
    "MediaPodcast",
    "MediaTrack",
]
