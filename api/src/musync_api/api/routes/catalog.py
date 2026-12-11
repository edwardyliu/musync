from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from musync_api import models, services
from musync_api.api import dependencies

router = APIRouter(
    dependencies=[
        Depends(dependencies.get_current_user),
        Depends(dependencies.rate_limit("api")),
    ]
)


@router.get("/album/{album_id}/tracks", response_model=list[models.MediaTrack])
def get_album_tracks(
    album_id: str,
    catalog_service: services.ITunesCatalogService = Depends(
        dependencies.get_catalog_service
    ),
) -> list[models.MediaTrack]:
    """Get all tracks for a catalog album."""
    return catalog_service.get_album_tracks(album_id)


@router.get("/artist/{artist_id}/tracks", response_model=list[models.MediaTrack])
def get_artist_tracks(
    artist_id: str,
    limit: int = Query(25, ge=1, le=50),
    catalog_service: services.ITunesCatalogService = Depends(
        dependencies.get_catalog_service
    ),
) -> list[models.MediaTrack]:
    """Get popular tracks for a catalog artist."""
    return catalog_service.get_artist_tracks(artist_id, limit=limit)


@router.get("/podcast/{podcast_id}/episodes", response_model=models.YouTubeSearchResponse)
def get_podcast_episodes(
    podcast_id: str,
    limit: int = Query(25, ge=1, le=50),
    catalog_service: services.ITunesCatalogService = Depends(
        dependencies.get_catalog_service
    ),
) -> models.YouTubeSearchResponse:
    """Get recent downloadable episodes for a podcast show."""
    episodes = catalog_service.get_podcast_episodes(podcast_id, limit=limit)
    return models.YouTubeSearchResponse(candidates=episodes)


@router.get("/track/{track_id}/youtube", response_model=models.YouTubeSearchResponse)
def get_track_youtube_candidates(
    track_id: str,
    limit: int = Query(10, ge=1, le=25),
    catalog_service: services.ITunesCatalogService = Depends(
        dependencies.get_catalog_service
    ),
    youtube_provider: services.YouTubeDownloadProvider = Depends(
        dependencies.get_youtube_provider
    ),
) -> models.YouTubeSearchResponse:
    """Resolve a catalog track to ranked YouTube audio candidates via yt-dlp."""
    track = catalog_service.get_track(track_id)
    candidates = youtube_provider.search_by_track(track, limit=limit)
    return models.YouTubeSearchResponse(candidates=candidates)


__all__ = ["router"]
