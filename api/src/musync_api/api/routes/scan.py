from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends

from musync_api import models, services
from musync_api.api import dependencies

router = APIRouter(
    dependencies=[
        Depends(dependencies.get_current_user),
        Depends(dependencies.rate_limit("api")),
    ]
)


@router.post("", response_model=models.NavidromeScanResponse)
def scan_navidrome(
    background_tasks: BackgroundTasks,
    navidrome_service: services.NavidromeService = Depends(
        dependencies.get_navidrome_service
    ),
) -> models.NavidromeScanResponse:
    """Trigger a Navidrome scan of all configured music libraries in the background."""
    if not navidrome_service.is_configured:
        return models.NavidromeScanResponse(
            success=False,
            message="Navidrome credentials are not configured on the API server.",
        )

    background_tasks.add_task(navidrome_service.scan)
    return models.NavidromeScanResponse(
        success=True,
        message="Navidrome library scan initiated in the background.",
    )


__all__ = ["router"]
