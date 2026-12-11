from __future__ import annotations

import logging
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import requests

from musync_api import exceptions, models

ITUNES_SEARCH_URL = "https://itunes.apple.com/search"
ITUNES_LOOKUP_URL = "https://itunes.apple.com/lookup"

_ENTITY_MAP: dict[models.CatalogSearchType, str] = {
    "track": "song",
    "album": "album",
    "artist": "musicArtist",
    "podcast": "podcast",
}


def parse_catalog_query(
    raw_query: str,
) -> tuple[str, tuple[models.CatalogSearchType, ...]]:
    """Parse a user query with optional trailing hashtag filter (e.g. 'muse #artist,album')."""
    text = (raw_query or "").strip()
    if not text:
        raise exceptions.ValidationException("Query must be a non-empty string")

    match = re.match(r"^(?P<query>.*?)\s*#(?P<types>[^#]+)\s*$", text)
    if not match:
        return text, models.CATALOG_SEARCH_TYPES

    query = (match.group("query") or "").strip()
    type_str = (match.group("types") or "").strip()
    if not query:
        raise exceptions.ValidationException("Query cannot be empty")

    seen: set[models.CatalogSearchType] = set()
    parsed_types: list[models.CatalogSearchType] = []
    raw_parts = [part.strip().lower() for part in type_str.split(",")]
    for part in raw_parts:
        if not part:
            continue
        if part in models.CATALOG_SEARCH_TYPES and part not in seen:
            seen.add(part)  # type: ignore[arg-type]
            parsed_types.append(part)  # type: ignore[arg-type]

    if not parsed_types:
        raise exceptions.ValidationException(
            f"No valid search type in hashtag filter. Allowed: {models.CATALOG_SEARCH_TYPES}."
        )

    return query, tuple(parsed_types)


def _upgrade_artwork(url: str | None, size: int = 600) -> list[models.MediaImage]:
    """Upgrade iTunes 100x100 thumbnail URLs to crisp square artwork."""
    if not url or not isinstance(url, str):
        return []
    high_res = re.sub(r"/\d+x\d+bb\.", f"/{size}x{size}bb.", url)
    return [models.MediaImage(url=high_res, width=size, height=size)]


def _extract_release_date(raw_date: str | None) -> str | None:
    if not raw_date or not isinstance(raw_date, str):
        return None
    return raw_date[:10]


def _coerce_track(item: dict[str, Any]) -> models.MediaTrack | None:
    track_id = item.get("trackId")
    track_name = item.get("trackName")
    if not track_id or not track_name:
        return None

    artist_id = str(item.get("artistId") or f"artist-{track_id}")
    artist_name = str(item.get("artistName") or "Unknown Artist")
    artists = [models.MediaArtist(id=artist_id, name=artist_name)]

    artwork = _upgrade_artwork(item.get("artworkUrl100") or item.get("artworkUrl60"))
    release_date = _extract_release_date(item.get("releaseDate"))
    genre = item.get("primaryGenreName")

    album: models.MediaAlbum | None = None
    collection_id = item.get("collectionId")
    collection_name = item.get("collectionName")
    if collection_id and collection_name:
        album = models.MediaAlbum(
            id=str(collection_id),
            name=str(collection_name),
            images=artwork,
            artists=artists,
            release_date=release_date,
            total_tracks=item.get("trackCount") if isinstance(item.get("trackCount"), int) else None,
            genre=genre if isinstance(genre, str) else None,
        )

    return models.MediaTrack(
        id=str(track_id),
        name=str(track_name),
        images=artwork,
        artists=artists,
        album=album,
        track_number=item.get("trackNumber") if isinstance(item.get("trackNumber"), int) else None,
        duration_ms=item.get("trackTimeMillis") if isinstance(item.get("trackTimeMillis"), int) else None,
        release_date=release_date,
        genre=genre if isinstance(genre, str) else None,
        preview_url=item.get("previewUrl") if isinstance(item.get("previewUrl"), str) else None,
    )


def _coerce_album(item: dict[str, Any]) -> models.MediaAlbum | None:
    collection_id = item.get("collectionId")
    collection_name = item.get("collectionName")
    if not collection_id or not collection_name:
        return None

    artist_id = str(item.get("artistId") or f"artist-{collection_id}")
    artist_name = str(item.get("artistName") or "Unknown Artist")
    artwork = _upgrade_artwork(item.get("artworkUrl100") or item.get("artworkUrl60"))
    genre = item.get("primaryGenreName")

    return models.MediaAlbum(
        id=str(collection_id),
        name=str(collection_name),
        images=artwork,
        artists=[models.MediaArtist(id=artist_id, name=artist_name)],
        release_date=_extract_release_date(item.get("releaseDate")),
        total_tracks=item.get("trackCount") if isinstance(item.get("trackCount"), int) else None,
        genre=genre if isinstance(genre, str) else None,
    )


def _coerce_artist(item: dict[str, Any]) -> models.MediaArtist | None:
    artist_id = item.get("artistId")
    artist_name = item.get("artistName")
    if not artist_id or not artist_name:
        return None
    genre = item.get("primaryGenreName")
    return models.MediaArtist(
        id=str(artist_id),
        name=str(artist_name),
        genres=[genre] if isinstance(genre, str) and genre.strip() else [],
    )


def _coerce_podcast(item: dict[str, Any]) -> models.MediaPodcast | None:
    collection_id = item.get("collectionId") or item.get("trackId")
    name = item.get("collectionName") or item.get("trackName")
    if not collection_id or not name:
        return None

    artwork = _upgrade_artwork(
        item.get("artworkUrl600") or item.get("artworkUrl100") or item.get("artworkUrl60")
    )
    genres = [g for g in item.get("genres", []) if isinstance(g, str) and g != "Podcasts"]

    return models.MediaPodcast(
        id=str(collection_id),
        name=str(name),
        author=str(item.get("artistName")) if item.get("artistName") else None,
        images=artwork,
        genres=genres,
        feed_url=item.get("feedUrl") if isinstance(item.get("feedUrl"), str) else None,
        episode_count=item.get("trackCount") if isinstance(item.get("trackCount"), int) else None,
    )


class ITunesCatalogService:
    """Zero-API-key catalog search for tracks, albums, artists, and podcasts via iTunes Search API."""

    def __init__(self, timeout: int = 10, country: str = "US") -> None:
        self.logger = logging.getLogger("ITunesCatalogService")
        self.timeout = timeout
        self.country = country

    def _get_json(self, url: str, params: dict[str, Any]) -> dict[str, Any]:
        try:
            response = requests.get(
                url,
                params=params,
                timeout=self.timeout,
                headers={"User-Agent": "MuSync/1.0 (self-hosted music organizer)"},
            )
            response.raise_for_status()
            payload = response.json()
            if not isinstance(payload, dict):
                raise exceptions.CatalogException("Unexpected catalog response shape")
            return payload
        except requests.RequestException as exc:
            self.logger.error("iTunes catalog request failed: %s", exc)
            raise exceptions.CatalogException("Catalog upstream request failed") from exc
        except ValueError as exc:
            raise exceptions.CatalogException("Invalid JSON from catalog upstream") from exc

    def _search_entity(
        self, query: str, search_type: models.CatalogSearchType, limit: int
    ) -> list[models.CatalogItem]:
        entity = _ENTITY_MAP[search_type]
        payload = self._get_json(
            ITUNES_SEARCH_URL,
            {
                "term": query,
                "entity": entity,
                "limit": limit,
                "country": self.country,
            },
        )
        results = payload.get("results", [])
        if not isinstance(results, list):
            return []

        items: list[models.CatalogItem] = []
        for entry in results:
            if not isinstance(entry, dict):
                continue
            parsed: models.CatalogItem | None = None
            if search_type == "track" and entry.get("kind") == "song":
                parsed = _coerce_track(entry)
            elif search_type == "album" and entry.get("collectionType") == "Album":
                parsed = _coerce_album(entry)
            elif search_type == "artist" and entry.get("wrapperType") == "artist":
                parsed = _coerce_artist(entry)
            elif search_type == "podcast" and entry.get("kind") == "podcast":
                parsed = _coerce_podcast(entry)
            if parsed is not None:
                items.append(parsed)
        return items

    def search(self, raw_query: str, limit: int = 10) -> list[models.CatalogItem]:
        """Search tracks, albums, artists, and/or podcasts in parallel."""
        if not isinstance(limit, int) or limit < 1 or limit > 50:
            raise exceptions.ValidationException("limit must be between 1 and 50")

        query, types = parse_catalog_query(raw_query)

        # Query requested entity types concurrently to keep search snappy.
        items: list[models.CatalogItem] = []
        with ThreadPoolExecutor(max_workers=len(types)) as pool:
            futures = [pool.submit(self._search_entity, query, t, limit) for t in types]
            for future in futures:
                items.extend(future.result())
        return items

    def get_track(self, track_id: str) -> models.MediaTrack:
        if not track_id.isdigit():
            raise exceptions.CatalogNotFoundError(f"Track '{track_id}' not found")
        payload = self._get_json(
            ITUNES_LOOKUP_URL,
            {"id": track_id, "entity": "song", "country": self.country},
        )
        for entry in payload.get("results", []):
            if isinstance(entry, dict) and entry.get("wrapperType") == "track":
                track = _coerce_track(entry)
                if track:
                    return track
        raise exceptions.CatalogNotFoundError(f"Track '{track_id}' not found")

    def get_album_tracks(self, album_id: str) -> list[models.MediaTrack]:
        if not album_id.isdigit():
            raise exceptions.CatalogNotFoundError(f"Album '{album_id}' not found")
        payload = self._get_json(
            ITUNES_LOOKUP_URL,
            {"id": album_id, "entity": "song", "limit": 200, "country": self.country},
        )
        results = payload.get("results", [])
        if not results:
            raise exceptions.CatalogNotFoundError(f"Album '{album_id}' not found")

        tracks: list[models.MediaTrack] = []
        for entry in results:
            if isinstance(entry, dict) and entry.get("wrapperType") == "track":
                track = _coerce_track(entry)
                if track:
                    tracks.append(track)
        return tracks

    def get_artist_tracks(self, artist_id: str, limit: int = 25) -> list[models.MediaTrack]:
        if not artist_id.isdigit():
            raise exceptions.CatalogNotFoundError(f"Artist '{artist_id}' not found")
        payload = self._get_json(
            ITUNES_LOOKUP_URL,
            {"id": artist_id, "entity": "song", "limit": limit, "country": self.country},
        )
        results = payload.get("results", [])
        if not results:
            raise exceptions.CatalogNotFoundError(f"Artist '{artist_id}' not found")

        tracks: list[models.MediaTrack] = []
        for entry in results:
            if isinstance(entry, dict) and entry.get("wrapperType") == "track":
                track = _coerce_track(entry)
                if track:
                    tracks.append(track)
        return tracks

    def get_podcast_episodes(
        self, podcast_id: str, limit: int = 25
    ) -> list[models.DownloadCandidate]:
        """Fetch recent downloadable podcast episodes for a given iTunes podcast ID."""
        if not podcast_id.isdigit():
            raise exceptions.CatalogNotFoundError(f"Podcast '{podcast_id}' not found")
        payload = self._get_json(
            ITUNES_LOOKUP_URL,
            {
                "id": podcast_id,
                "media": "podcast",
                "entity": "podcastEpisode",
                "limit": limit,
                "country": self.country,
            },
        )
        results = payload.get("results", [])
        if not results:
            raise exceptions.CatalogNotFoundError(f"Podcast '{podcast_id}' not found")

        show_name = ""
        show_art: str | None = None
        episodes: list[models.DownloadCandidate] = []
        for entry in results:
            if not isinstance(entry, dict):
                continue
            wrapper = entry.get("wrapperType")
            if wrapper == "track" and entry.get("kind") == "podcast":
                show_name = str(entry.get("collectionName") or entry.get("trackName") or "")
                art_list = _upgrade_artwork(entry.get("artworkUrl600") or entry.get("artworkUrl100"))
                show_art = art_list[0].url if art_list else None
            elif wrapper == "podcastEpisode":
                episode_url = entry.get("episodeUrl")
                episode_title = entry.get("trackName")
                if not isinstance(episode_url, str) or not episode_url or not episode_title:
                    continue
                ep_art_list = _upgrade_artwork(
                    entry.get("artworkUrl600") or entry.get("artworkUrl160")
                )
                episodes.append(
                    models.DownloadCandidate(
                        id=str(entry.get("trackId") or episode_title),
                        title=str(episode_title),
                        artist=show_name or str(entry.get("collectionName") or "Podcast"),
                        duration_ms=int(entry.get("trackTimeMillis") or 0),
                        confidence=1.0,
                        url=episode_url,
                        upload_date=_extract_release_date(entry.get("releaseDate")),
                        thumbnail=ep_art_list[0].url if ep_art_list else show_art,
                        description=entry.get("shortDescription") or entry.get("description"),
                        extractor="podcast_rss",
                    )
                )
        return episodes


__all__ = [
    "ITunesCatalogService",
    "parse_catalog_query",
]
