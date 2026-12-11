from __future__ import annotations

import re
from collections.abc import Iterable
from pathlib import Path

from musync_api import exceptions

_MULTI_SPACE_RE = re.compile(r"\s+")
_WINDOWS_RESERVED_NAMES = {
    "CON",
    "PRN",
    "AUX",
    "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}


def is_cjk_char(char: str) -> bool:
    """Check whether a character belongs to common CJK Unicode blocks."""
    return (
        "\u4e00" <= char <= "\u9fff"
        or "\u3400" <= char <= "\u4dbf"
        or "\u3040" <= char <= "\u309f"
        or "\u30a0" <= char <= "\u30ff"
        or "\uac00" <= char <= "\ud7af"
        or "\u1100" <= char <= "\u11ff"
    )


def sanitize_filename(raw_value: str, fallback: str = "Untitled", max_length: int = 120) -> str:
    """Produce a cross-platform safe filename/directory component preserving Unicode/CJK."""
    filtered = "".join(
        ch
        for ch in (raw_value or "")
        if ch in (" ", "-", "_", "#", "(", ")", "'", "&")
        or ch.isalnum()
        or is_cjk_char(ch)
    )
    cleaned = _MULTI_SPACE_RE.sub(" ", filtered).strip(" .")
    if len(cleaned) > max_length:
        cleaned = cleaned[:max_length].rstrip(" .")
    if not cleaned or cleaned.upper() in _WINDOWS_RESERVED_NAMES:
        return fallback
    return cleaned


def resolve_safe_destination(
    music_root: Path,
    directory_parts: Iterable[str],
    filename: str,
) -> Path:
    """Resolve destination path under music_root and enforce zero path-traversal escape."""
    root_resolved = music_root.resolve()
    dest_dir = root_resolved
    for part in directory_parts:
        dest_dir = dest_dir / part
    dest_path = (dest_dir / filename).resolve()

    if not dest_path.is_relative_to(root_resolved):
        raise exceptions.ValidationException("Resolved destination escapes music library root.")
    return dest_path


__all__ = [
    "is_cjk_char",
    "resolve_safe_destination",
    "sanitize_filename",
]
