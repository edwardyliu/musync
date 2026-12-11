# MuSync API

FastAPI backend for MuSync v1.0.0 managed with **[uv](https://docs.astral.sh/uv/)**: zero-API-key iTunes catalog search, `yt-dlp` YouTube/URL audio extraction, Mutagen ID3v2.3 tagging, Navidrome Subsonic library scanning & user/library provisioning, and family-only authentication with mandatory TOTP 2FA.

See the root [README.md](../README.md) for Docker & local setup instructions, and [docs/DESIGN.md](../docs/DESIGN.md) for full architecture, Mermaid diagrams, security model, and API reference.

## Quick Local Commands (`uv`)

```bash
uv sync
uv run musync-api users create admin --admin
MUSYNC_ENV=development API_RELOAD=true uv run musync-api serve
uv run pytest
uv run ruff check src tests
```
