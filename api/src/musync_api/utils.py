from __future__ import annotations

import importlib.metadata
import tomllib
from pathlib import Path


def get_package_version() -> str:
    """Return the installed package version, falling back to pyproject.toml in dev."""
    try:
        return importlib.metadata.version("musync-api")
    except importlib.metadata.PackageNotFoundError:
        pyproject_path = Path(__file__).resolve().parents[2] / "pyproject.toml"
        if pyproject_path.exists():
            with open(pyproject_path, "rb") as file:
                metadata = tomllib.load(file)
                return str(metadata["project"]["version"])
        return "0.0.0-dev"


__all__ = [
    "get_package_version",
]
