# syntax=docker/dockerfile:1

FROM python:3.12-slim-bookworm AS builder
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never

WORKDIR /app

# Install locked third-party dependencies first for optimal Docker layer caching
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project

# Copy application source and install the musync-api project non-editably
COPY src ./src
RUN uv sync --frozen --no-dev --no-editable

FROM python:3.12-slim-bookworm AS runtime

LABEL org.opencontainers.image.title="MuSync API" \
      org.opencontainers.image.description="Self-hosted family music & podcast downloader API for Navidrome" \
      org.opencontainers.image.source="https://github.com/edwardyliu/musync" \
      org.opencontainers.image.licenses="MIT"

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:$PATH" \
    MUSYNC_ENV=production \
    MUSYNC_DB_PATH=/data/musync.db \
    NAVIDROME_MUSIC_PATH=/music \
    API_HOST=0.0.0.0 \
    API_PORT=8000

# FFmpeg is required by yt-dlp for audio extraction and transcoding
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Non-root user with standard UID/GID 1000 matching typical homelab host volumes
ARG PUID=1000
ARG PGID=1000
RUN groupadd --gid ${PGID} musync \
    && useradd --uid ${PUID} --gid ${PGID} --create-home --shell /usr/sbin/nologin musync \
    && mkdir -p /data /music \
    && chown -R musync:musync /data /music

WORKDIR /app
COPY --from=builder --chown=musync:musync /app/.venv /app/.venv

USER musync

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8000/health || exit 1

ENTRYPOINT ["musync-api"]
CMD ["serve"]
