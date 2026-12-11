from __future__ import annotations

import logging
import shutil
import tempfile
import threading
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, Query

from musync_api import configs, db, exceptions, models, services
from musync_api.api import dependencies, utils

logger = logging.getLogger("musync_api.routes.download")

router = APIRouter(
    dependencies=[Depends(dependencies.get_current_user)],
)


@router.get("/history", response_model=list[models.DownloadHistoryEntry])
def get_download_history(
    limit: int = Query(50, ge=1, le=200),
    current_user: models.UserInfo = Depends(dependencies.get_current_user),
    database: db.MuSyncDatabase = Depends(dependencies.get_database),
) -> list[models.DownloadHistoryEntry]:
    """Return the authenticated family member's recent downloads."""
    rows = database.list_download_history(current_user.id, limit=limit)
    return [models.DownloadHistoryEntry(**row) for row in rows]


@router.post(
    "",
    response_model=models.DownloadResponse,
    dependencies=[Depends(dependencies.rate_limit("download"))],
)
def download_media(
    request: models.DownloadRequest,
    background_tasks: BackgroundTasks,
    current_user: models.UserInfo = Depends(dependencies.get_current_user),
    config: configs.MuSyncConfig = Depends(dependencies.get_config),
    database: db.MuSyncDatabase = Depends(dependencies.get_database),
    youtube_provider: services.YouTubeDownloadProvider = Depends(
        dependencies.get_youtube_provider
    ),
    mutagen_wrapper: services.MutagenWrapper = Depends(
        dependencies.get_mutagen_wrapper
    ),
    navidrome_service: services.NavidromeService = Depends(
        dependencies.get_navidrome_service
    ),
    semaphore: threading.BoundedSemaphore = Depends(
        dependencies.get_download_semaphore
    ),
) -> models.DownloadResponse:
    """Download media via yt-dlp, embed ID3 tags, save into user/shared folder, and scan."""
    if not youtube_provider.validate_source(request.source_url):
        raise exceptions.ValidationException("Unsupported or unsafe media URL.")

    primary_artist = (
        request.metadata.artists[0] if request.metadata.artists else "Unknown Artist"
    )
    folder_artist = (
        request.metadata.album_artist.strip()
        if request.metadata.album_artist and request.metadata.album_artist.strip()
        else primary_artist
    )
    sanitized_title = utils.sanitize_filename(request.metadata.name, fallback="Untitled Track")
    sanitized_artist = utils.sanitize_filename(folder_artist, fallback="Unknown Artist")

    # Route downloads to the authenticated user's Navidrome library folder or shared folder.
    scope_folder = (
        config.navidrome.shared_folder
        if request.library_scope == "shared"
        else current_user.folder_name
    )
    if request.metadata.category == "podcast":
        show_folder = utils.sanitize_filename(
            request.metadata.album or primary_artist, fallback="Podcasts"
        )
        sub_folders = [scope_folder, "Podcasts", show_folder]
        audio_filename_base = sanitized_title
    elif request.metadata.album and request.metadata.album.strip():
        sanitized_album = utils.sanitize_filename(request.metadata.album, fallback="Album")
        sub_folders = [scope_folder, sanitized_artist, sanitized_album]
        audio_filename_base = (
            f"{request.metadata.track_number:02d} - {sanitized_title}"
            if request.metadata.track_number is not None
            else sanitized_title
        )
    else:
        sub_folders = [scope_folder, sanitized_artist]
        audio_filename_base = sanitized_title

    music_root = Path(config.navidrome.music_path).resolve()
    music_root.mkdir(parents=True, exist_ok=True)

    # Cap simultaneous ffmpeg/yt-dlp jobs to keep homelab CPU and I/O responsive.
    acquired = semaphore.acquire(timeout=30)
    if not acquired:
        raise exceptions.RateLimitError(
            "Too many concurrent downloads in progress. Please retry shortly."
        )

    try:
        with tempfile.TemporaryDirectory(prefix="musync_") as tmp_dir:
            artifact = youtube_provider.download(
                source_url=request.source_url,
                target_dir=tmp_dir,
                audio_name=audio_filename_base,
                audio_quality=request.quality,
            )
            if not artifact.success or not artifact.path:
                err_msg = artifact.error_message or "Failed to download media"
                database.record_download(
                    user_id=current_user.id,
                    username=current_user.username,
                    title=request.metadata.name,
                    artist=primary_artist,
                    album=request.metadata.album,
                    category=request.metadata.category,
                    library_scope=request.library_scope,
                    quality=request.quality,
                    source_url=request.source_url,
                    relative_path=None,
                    status="failure",
                    message=err_msg,
                )
                raise exceptions.YouTubeException(err_msg)

            source_path = Path(artifact.path)
            if source_path.suffix.lower() == ".mp3":
                mutagen_wrapper.apply(artifact, request.metadata)

            dest_path = utils.resolve_safe_destination(
                music_root, sub_folders, source_path.name
            )
            dest_path.parent.mkdir(parents=True, exist_ok=True)
            relative_path = dest_path.relative_to(music_root).as_posix()

            if dest_path.exists():
                if not request.force:
                    msg = f"File '{relative_path}' already exists (enable Force to overwrite)."
                    database.record_download(
                        user_id=current_user.id,
                        username=current_user.username,
                        title=request.metadata.name,
                        artist=primary_artist,
                        album=request.metadata.album,
                        category=request.metadata.category,
                        library_scope=request.library_scope,
                        quality=request.quality,
                        source_url=request.source_url,
                        relative_path=relative_path,
                        status="failure",
                        message=msg,
                    )
                    return models.DownloadResponse(
                        success=False,
                        message=msg,
                        relative_path=relative_path,
                        scan_triggered=False,
                    )
                dest_path.unlink()

            shutil.move(source_path.as_posix(), dest_path.as_posix())

            scan_triggered = False
            if request.auto_scan and navidrome_service.is_configured:
                background_tasks.add_task(navidrome_service.scan)
                scan_triggered = True

            success_msg = f"Saved to {relative_path}"
            database.record_download(
                user_id=current_user.id,
                username=current_user.username,
                title=request.metadata.name,
                artist=primary_artist,
                album=request.metadata.album,
                category=request.metadata.category,
                library_scope=request.library_scope,
                quality=request.quality,
                source_url=request.source_url,
                relative_path=relative_path,
                status="success",
                message=success_msg,
            )
            logger.info("User '%s' downloaded %s", current_user.username, relative_path)
            return models.DownloadResponse(
                success=True,
                message=success_msg,
                relative_path=relative_path,
                scan_triggered=scan_triggered,
            )
    finally:
        semaphore.release()


__all__ = ["router"]
