from __future__ import annotations

from pydantic import BaseModel


class NavidromeScanResponse(BaseModel):
    success: bool
    message: str | None = None


__all__ = [
    "NavidromeScanResponse",
]
