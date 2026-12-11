from __future__ import annotations

import hashlib


def get_hash_digest(file_path: str, algorithm: str = "sha256") -> str:
    """Calculate the hash digest of a file.

    Args:
        file_path (str): Path to the file.
        algorithm (str): Hash algorithm to use. Defaults to 'sha256'.

    Returns:
        str: The hash digest of the file.
    """

    with open(file_path, "rb") as f:
        # Use hashlib.file_digest to compute the hash
        hash_digest = hashlib.file_digest(f, algorithm)

    return hash_digest.hexdigest()


__all__ = [
    "get_hash_digest",
]
