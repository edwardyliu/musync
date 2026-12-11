from __future__ import annotations

from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class NavidromeConfig(BaseSettings):
    """Navidrome media root and Subsonic API configuration."""

    music_path: str = Field(
        default=(Path.cwd() / "music").as_posix(),
        validation_alias="NAVIDROME_MUSIC_PATH",
    )
    shared_folder: str = Field(
        default="shared",
        validation_alias="NAVIDROME_SHARED_FOLDER",
    )
    api_url: str = Field(
        default="http://localhost:4533",
        validation_alias="NAVIDROME_API_URL",
    )
    username: str = Field(
        default="",
        validation_alias="NAVIDROME_USERNAME",
    )
    password: str = Field(
        default="",
        validation_alias="NAVIDROME_PASSWORD",
    )

    model_config = SettingsConfigDict(
        env_prefix="NAVIDROME_",
        case_sensitive=True,
        extra="ignore",
    )
