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


@router.get("/youtube", response_model=models.YouTubeSearchResponse)
def search_youtube(
    q: str = Query(..., min_length=1, max_length=256),
    limit: int = Query(10, ge=1, le=50),
    youtube_provider: services.YouTubeDownloadProvider = Depends(
        dependencies.get_youtube_provider
    ),
) -> models.YouTubeSearchResponse:
    """Search YouTube videos, music, and podcasts via yt-dlp."""
    candidates = youtube_provider.search(q.strip(), limit=limit)
    return models.YouTubeSearchResponse(candidates=candidates)


@router.get("/url", response_model=models.DownloadCandidate)
def inspect_media_url(
    url: str = Query(..., min_length=8, max_length=1024),
    youtube_provider: services.YouTubeDownloadProvider = Depends(
        dependencies.get_youtube_provider
    ),
) -> models.DownloadCandidate:
    """Inspect a direct media URL (YouTube, SoundCloud, Bandcamp, podcast audio) via yt-dlp."""
    return youtube_provider.inspect_url(url.strip())


@router.get("/catalog", response_model=models.CatalogSearchResponse)
def search_catalog(
    q: str = Query(..., min_length=1, max_length=256),
    limit: int = Query(10, ge=1, le=50),
    catalog_service: services.ITunesCatalogService = Depends(
        dependencies.get_catalog_service
    ),
) -> models.CatalogSearchResponse:
    """Search tracks, albums, artists, and podcasts via the zero-key iTunes catalog."""
    items = catalog_service.search(q.strip(), limit=limit)
    return models.CatalogSearchResponse(items=items)


__all__ = ["router"]
