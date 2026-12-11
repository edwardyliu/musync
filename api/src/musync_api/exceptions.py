from __future__ import annotations


class MuSyncException(Exception):
    """Base exception for all MuSync domain errors."""


class ValidationException(MuSyncException):
    """Raised when user input or configuration validation fails."""


class AuthenticationError(MuSyncException):
    """Raised when credentials, 2FA codes, or sessions are invalid."""


class AuthorizationError(MuSyncException):
    """Raised when an authenticated user lacks permission for an action."""


class RateLimitError(MuSyncException):
    """Raised when a client exceeds configured request rate limits."""


class CatalogException(MuSyncException):
    """Raised when upstream music/podcast catalog lookup fails."""


class CatalogNotFoundError(CatalogException):
    """Raised when a requested catalog resource is not found."""


class YouTubeException(MuSyncException):
    """Raised when yt-dlp search, inspection, or download operations fail."""


class MutagenException(MuSyncException):
    """Raised when audio file ID3 tagging fails."""


class NavidromeException(MuSyncException):
    """Raised when Navidrome/Subsonic API operations fail."""


class NavidromeAuthError(NavidromeException):
    """Raised when Navidrome/Subsonic authentication fails."""
