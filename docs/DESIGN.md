# MuSync v1.0.0 — Architecture & Design Document

> **Self-hosted family music & podcast downloader with `uv`-managed FastAPI backend, mandatory TOTP 2FA, per-user Navidrome libraries, and multi-device streaming.**

---

## 1. Goals & Architectural Pivot

MuSync enables a small, trusted group of family members to discover tracks, albums, artists, YouTube videos, and podcasts from any device (desktop, iPad, iPhone), listen to previews inline, extract and tag MP3 audio via `yt-dlp` + `FFmpeg` + `Mutagen`, organize files into **per-user** or **shared** folders, and stream immediately through **Navidrome** and any OpenSubsonic / Subsonic app.

### Why Spotify Was Removed
Following Spotify's 2025–2026 developer policy overhaul (mandatory paid Premium accounts for development apps, tight user/quota limits, and deprecated metadata endpoints), MuSync v1.0.0 **completely removes `spotipy` and all Spotify credentials**. Discovery now uses a **zero-API-key, dual-source engine**:
1. **Apple iTunes Search & Lookup API** (public, no API key): Fast search and drill-down for **songs/tracks**, **albums**, **artists**, **podcasts**, and **downloadable podcast episodes** with high-res `600x600` artwork, track numbers, release dates, genres, and 30-second audio previews.
2. **Pure `yt-dlp` Engine**:
   - Direct **YouTube search** for videos, live sets, remixes, and video podcasts.
   - Automatic **ranked YouTube matching** when downloading a catalog track.
   - **Direct URL inspection & download** for any `yt-dlp`-supported URL (YouTube, YouTube Music, SoundCloud, Bandcamp, direct podcast episode audio).

---

## 2. Repository Folder Structure

```text
musync/
├── .env.example                    # Root Docker Compose environment template
├── docker-compose.yml              # 3-container homelab stack (navidrome, musync-api, musync-ui)
├── README.md                       # Step-by-step deployment, CLI onboarding, and usage guide
├── docs/
│   ├── DESIGN.md                   # This architecture & security design document
│   └── screenshots/                # Live UI screenshots embedded in README.md
│       ├── catalog-search.png
│       ├── download-modal.png
│       ├── login-2fa.png
│       └── mobile-view.png
├── api/                            # Python 3.12 FastAPI backend (managed by uv)
│   ├── Dockerfile                  # Multi-stage uv + Python 3.12-slim + FFmpeg (non-root)
│   ├── pyproject.toml              # Project metadata, PEP 735 dependency groups, coverage >= 90%
│   ├── uv.lock                     # Locked reproducible dependency graph
│   ├── src/musync_api/
│   │   ├── server.py               # FastAPI factory, lifespan (SQLite + Navidrome admin bootstrap)
│   │   ├── cli.py                  # `musync-api` CLI (`serve`, `users create/qr/invite/list/...`)
│   │   ├── exceptions.py           # Domain exception hierarchy
│   │   ├── configs/                # Typed pydantic-settings modules (api, auth, navidrome)
│   │   ├── db/                     # WAL-mode SQLite repository
│   │   ├── models/                 # Pydantic request/response schemas
│   │   ├── api/                    # Dependencies, middleware (headers + rate limiter), routes
│   │   └── services/               # Auth/2FA, iTunes catalog, yt-dlp, Mutagen tagger, Navidrome
│   └── tests/                      # Mocked unit & integration tests (95% coverage)
└── ui/                             # React 19 + TanStack Start + Vite 8 web app
    ├── Dockerfile                  # Multi-stage Node 22-alpine SSR container (non-root)
    ├── server.mjs                  # Production entry point (wires server/*)
    ├── server/                     # Router, /api/* proxy, static + precompressed assets, CSP/cache headers (+ tests)
    ├── sw/sw.js                    # Service worker template (app-shell cache, never caches /api)
    ├── scripts/                    # postbuild.mjs (SW versioning, .br/.gz) + generate-pwa-assets.mjs
    ├── vitest.config.ts            # Vitest + v8 coverage (>= 90% enforced on lib/store/pwa)
    ├── public/                     # Manifest, any/maskable/Apple icons, iOS splash screens, offline.html
    └── src/
        ├── app/                    # File-based routes (/, /login, /invite, __root with PWA/iOS head tags)
        ├── components/             # app/ shell, auth/, player/, modals/, panels/{search,sidebar}, ui/ (shadcn)
        ├── hooks/                  # Reusable hooks (online status, clipboard, library scan, tracked download)
        ├── lib/                    # Axios API client + pure, tested logic (mappers, query keys, PWA helpers)
        ├── pwa/                    # iOS launch-screen device list + head-link builder
        ├── store/                  # Zustand persisted search & pending download state + tests
        └── types/                  # Shared TypeScript interfaces (mirror API models)
```

### Progressive Web App

- **Manifest** (`public/manifest.webmanifest`): standalone display, `any` + `maskable` icons,
  shortcuts. **iOS** additionally gets `apple-touch-icon` (180/167/152), `apple-mobile-web-app-*`
  meta, and per-device `apple-touch-startup-image` launch screens (generated from `icon.svg`).
- **Service worker** (`sw/sw.js` → `/sw.js`): precaches hashed assets + shell files at install;
  `/assets/*` cache-first, navigations network-first (5s timeout) with per-path HTML fallback and
  `offline.html`. `/api/*` and cross-origin requests are never intercepted. Updates wait until the
  user taps *Reload* (no mid-session asset swaps), then old caches are purged.
- **Offline UX**: `AuthGuard` distinguishes network failures from sign-out, so an installed app
  launched offline shows a reconnect screen instead of the login form.

---

## 3. System & Deployment Architecture

```mermaid
flowchart LR
    subgraph Family["Family Devices (Desktop / iPad / iPhone)"]
        Browser["Web Browser / PWA (https://musync.example.com)"]
        SubsonicApp["Amperfy / Symfonium / Feishin / Substreamer"]
    end

    CF["Cloudflare Proxied DNS (TLS + CF-Connecting-IP)"]
    NPM["Nginx Proxy Manager (TLS -> HTTP Upstream)"]

    subgraph Homelab["Homelab Server (Docker Compose)"]
        UI["musync-ui (:3000 — TanStack Start + /api Reverse Proxy)"]
        API["musync-api (Internal :8000 — FastAPI + uv + yt-dlp + FFmpeg)"]
        DB[("SQLite (/data/musync.db)")]
        Media[("Shared Media Volume (/music)")]
        Navidrome["Navidrome (:4533 Multi-Library + inotify Watcher)"]
    end

    subgraph External["Public Sources (Zero API Keys)"]
        iTunes["iTunes Search & Lookup API"]
        YT["YouTube / SoundCloud / Podcast Audio"]
    end

    Browser -->|HTTPS| CF
    CF -->|HTTPS| NPM
    NPM -->|"HTTP :3000"| UI
    UI -->|"/api/* (Docker Internal)"| API
    API <--> DB
    API -->|Catalog Search & 30s Previews| iTunes
    API -->|yt-dlp Search & Extraction| YT
    API -->|"Write ID3v2.3 MP3s (rw)"| Media
    API -->|"createAdmin / user+library / startScan"| Navidrome
    Navidrome -->|"Read Libraries (ro)"| Media
    SubsonicApp -->|OpenSubsonic API| CF
    NPM -->|"HTTP :4533 (music.example.com)"| Navidrome
```

### Component Responsibilities

| Component | Stack | Role |
| :--- | :--- | :--- |
| **`musync-api`** | Python 3.12, `uv`, FastAPI, Uvicorn, SQLite, `yt-dlp`, FFmpeg, Mutagen | Private internal backend (not published on host ports). Single source of truth for auth, TOTP 2FA, rate limiting, catalog/YouTube/URL search, audio extraction, ID3 tagging, per-user file placement, Navidrome admin bootstrap, and library scans. |
| **`musync-ui`** | React 19, TanStack Start/Router/Query, Vite 8, Tailwind CSS v4, shadcn/ui, Node 22 (`server.mjs`) | Responsive web UI & PWA + built-in streaming `/api/*` reverse proxy to `http://musync-api:8000`. Lets Nginx Proxy Manager route `musync.example.com` via a single plain HTTP Proxy Host (`:3000`) with same-origin cookies and zero secrets in the UI container. |
| **`navidrome`** | `deluan/navidrome` (v0.58+ Multi-Library) | Mounts `/music` read-only, runs real-time `inotify` watcher (`ND_SCANNER_WATCHERWAIT=5s`) + hourly fallback, and serves isolated per-user + shared libraries over the OpenSubsonic API. |

---

## 4. Media Organization, Metadata Auto-Fill & Navidrome Discovery

Navidrome v0.58+ natively supports **multiple libraries** inside one container with per-user permissions. MuSync maps each family member to a unique validated `folder_name` slug inside `/music`:

```text
/music/
├── shared/                              # Shared family library (Library #1, visible to all by default)
│   ├── <Album Artist>/
│   │   └── <Album>/
│   │       └── 01 - <Track Title>.mp3
│   └── Podcasts/
│       └── <Podcast Show>/
│           └── <Episode Title>.mp3
├── alice/                               # Alice's personal library (only visible to Alice + admins)
│   ├── Daft Punk/
│   │   └── Discovery/
│   │       ├── 01 - One More Time.mp3
│   │       └── 02 - Aerodynamic.mp3
│   └── Podcasts/
│       └── Darknet Diaries/
│           └── Ep 140.mp3
└── bob/                                 # Bob's personal library (only visible to Bob + admins)
    └── Radiohead/
        └── In Rainbows/
            └── 07 - Reckoner.mp3
```

### Download, Tagging & Discovery Pipeline

```mermaid
flowchart TD
    Req["POST /download (Authenticated User)"] --> Val["SSRF Check (Public HTTP/S, Block Private/Loopback IPs)"]
    Val --> Sem["Acquire Concurrency Semaphore (API_MAX_CONCURRENT_DOWNLOADS)"]
    Sem --> Tmp["Create Isolated Temporary Directory"]
    Tmp --> Ytdlp["yt-dlp + FFmpeg Extract (44.1kHz Stereo MP3, 128-320kbps, <=500MB)"]
    Ytdlp --> Tag["Mutagen ID3v2.3 (TIT2, TPE1, TPE2, TALB, TRCK, TDRC, TCON + Allowlisted APIC Art)"]
    Tag --> Safe["Sanitize Filenames & Assert Path Inside /music/<user|shared>/"]
    Safe --> Move["Move Tagged MP3 into Destination Library"]
    Move --> Hist["Insert Audit Record into SQLite download_history"]
    Hist --> Scan["Background Subsonic startScan.view + Navidrome 5s inotify Watcher"]
    Scan --> Done["Return Safe relative_path & scan_triggered"]
```

- **Multi-layer metadata auto-population**: Every Navidrome tag (`Title`, `Artist(s)`, `Album Artist` (`TPE2`), `Album / Show`, `Track #`, `Release Date / Year`, `Genre`, and `Cover Art URL`) is automatically populated from iTunes Catalog → `yt-dlp` structured metadata → smart `"Artist - Title"` parsing (stripping `[Official Video]`/`- Topic` noise) → channel/upload-date fallbacks, leaving a field blank only when genuinely unavailable. Every field is editable in the Download Modal before saving.
- **Triple-layer auto-discovery**: Instant post-download Subsonic `startScan.view` + Navidrome `ND_SCANNER_WATCHERWAIT=5s` real-time filesystem watcher + `ND_SCANSCHEDULE=@every 1h` fallback.

---

## 5. Family-Only Auth, CLI QR Onboarding & TOTP 2FA

Public registration is **disabled**. Accounts are provisioned via the backend CLI (or optional admin-only invite tokens).

### Boot-Time Navidrome Admin & Unified CLI Flow
1. On `docker compose up`, `musync-api` waits for `navidrome` to become healthy and idempotently calls `POST /auth/createAdmin` using `NAVIDROME_USERNAME` and `NAVIDROME_PASSWORD` from `.env` (`200` on first boot, `403` no-op thereafter).
2. Running `docker compose exec -it musync-api musync-api users create [username]` prompts for **Username**, **Display Name**, and **Password**, creates `/music/<username>`, provisions the matching **Navidrome user + personal library**, prints a **scannable terminal QR code** (with optional `.svg`/`.png` export), confirms a 6-digit TOTP code, and prints 8 one-time recovery codes.

### Authentication & Enrollment Sequence

```mermaid
sequenceDiagram
    participant Admin as Admin Terminal (CLI)
    participant User as Family Member (Browser)
    participant UI as musync-ui (:3000)
    participant API as musync-api (:8000)
    participant DB as SQLite
    participant Nav as Navidrome (:4533)

    Admin->>API: musync-api users create alice
    API->>DB: Store user (Argon2id hash + Fernet TOTP secret)
    API->>Nav: POST /api/library (/music/alice) & POST /api/user (alice)
    API-->>Admin: Print terminal QR code + manual key + 8 recovery codes

    Note over User,Nav: Everyday Web Sign-In
    User->>UI: Enter username + password at /login
    UI->>API: POST /api/auth/login (proxied internally)
    API->>DB: Verify Argon2id password & lockout state
    API-->>UI: { status: "totp_required", challenge_token }
    User->>UI: Enter 6-digit TOTP (or 1-time backup code)
    UI->>API: POST /api/auth/2fa/verify
    API->>DB: Verify RFC 6238 code & step > last_totp_step, insert hashed session
    API-->>UI: Set-Cookie (HttpOnly, Secure, SameSite=Lax)
```

---

## 6. SQLite Data Model

Stored in WAL mode at `MUSYNC_DB_PATH` (`/data/musync.db`):

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : holds
    USERS ||--o{ AUTH_CHALLENGES : initiates
    USERS ||--o{ RECOVERY_CODES : owns
    USERS ||--o{ INVITES : creates
    USERS ||--o{ DOWNLOAD_HISTORY : records

    USERS {
        int id PK
        string username UK
        string display_name
        string password_hash "Argon2id"
        string role "admin | member"
        string folder_name UK
        string totp_secret_enc "Fernet encrypted"
        int totp_enabled
        int last_totp_step "Replay protection"
        int is_active
        int failed_login_attempts
        string locked_until
    }

    SESSIONS {
        string token_hash PK "SHA-256 of 256-bit token"
        int user_id FK
        string created_at
        string last_seen_at
        string expires_at
        string ip_address
    }

    AUTH_CHALLENGES {
        string token_hash PK "SHA-256"
        int user_id FK
        string purpose "totp_setup | totp_verify"
        string pending_totp_secret_enc
        string expires_at
    }

    RECOVERY_CODES {
        int id PK
        int user_id FK
        string code_hash "SHA-256"
        string used_at
    }

    INVITES {
        int id PK
        string token_hash UK "SHA-256"
        string username
        string folder_name
        string role
        string expires_at
        string claimed_at
    }

    DOWNLOAD_HISTORY {
        int id PK
        int user_id FK
        string title
        string artist
        string album
        string category "music | podcast"
        string library_scope "personal | shared"
        string relative_path
        string status "success | failure"
    }
```

---

## 7. REST API Reference

All endpoints except `/health`, `/`, and `/auth/*` require a valid, 2FA-verified session cookie (accessed via `/api/*` through `musync-ui`).

| Group | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| System | `GET /health` | Public | Liveness & version probe |
| Auth | `GET /auth/me` | Cookie (optional) | Current auth status & user profile |
| Auth | `POST /auth/login` | Public (rate-limited) | Password step → returns `totp_setup_required` or `totp_required` |
| Auth | `POST /auth/2fa/setup` | Challenge token | Generate TOTP secret + inline SVG QR code |
| Auth | `POST /auth/2fa/confirm` | Challenge token | Confirm first code, enable 2FA, issue 8 backup codes & session cookie |
| Auth | `POST /auth/2fa/verify` | Challenge token | Verify 6-digit TOTP or backup code & issue session cookie |
| Auth | `POST /auth/invite/claim` | Public (rate-limited) | Claim one-time family invite & start 2FA setup |
| Auth | `POST /auth/logout` / `logout-all` | Cookie / User | Revoke current or all active sessions |
| Admin | `GET /admin/users`, `GET/POST /admin/invites` | Admin | List family accounts & generate 48h invite links |
| Admin | `POST /admin/users/{u}/reset-2fa`, `/active` | Admin | Reset 2FA or enable/disable family member |
| Search | `GET /search/catalog`, `/youtube`, `/url` | User | Search iTunes catalog, YouTube (`yt-dlp`), or inspect any direct media URL |
| Catalog | `GET /catalog/album/{id}/tracks`, `/artist/{id}/tracks` | User | Fetch tracks for an album or artist |
| Catalog | `GET /catalog/podcast/{id}/episodes` | User | Fetch downloadable podcast episodes |
| Catalog | `GET /catalog/track/{id}/youtube` | User | Ranked YouTube audio candidates for a catalog track |
| Download | `POST /download`, `GET /download/history` | User (rate-limited) | Download, tag, save to personal/shared folder, record history, scan Navidrome |
| Scan | `POST /scan` | User | Trigger background Navidrome library scan |

---

## 8. Security Threat Model & Hardening Controls

| Threat | Mitigation Implemented |
| :--- | :--- |
| **Unauthorized LAN/WAN access** | Every business route enforces `Depends(get_current_user)` (or `require_admin`); `musync-api` is never exposed on host ports; public registration does not exist. |
| **Credential stuffing / brute force** | Argon2id (`time_cost=3, memory_cost=64MiB`) + timing-equalized unknown-user verify + per-IP sliding-window rate limiting honoring `CF-Connecting-IP` + 5-failure 15-minute lockout + mandatory TOTP 2FA. |
| **TOTP replay / DB compromise** | TOTP secrets Fernet-encrypted at rest (`MUSYNC_SECRET_KEY`); `last_totp_step` blocks code reuse within 30s; session tokens & recovery codes stored SHA-256 hashed. |
| **SSRF via media or artwork URLs** | `yt-dlp` source URLs block non-HTTP(S) schemes and DNS-resolve-check against loopback/RFC1918/link-local IPs. Artwork downloads enforce an HTTPS CDN host allowlist (`*.mzstatic.com`, `*.ytimg.com`, `coverartarchive.org`), `allow_redirects=False`, MIME check, and 5 MB cap. |
| **Path traversal & disk DoS** | Cross-platform filename sanitizer + `dest_path.is_relative_to(music_root)` enforcement + `500 MB` `yt-dlp` filesize cap + download concurrency semaphore. |
| **XSS / Open Redirect / Clickjacking** | Strict relative-path redirect validation; `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Cache-Control: no-store` on `/auth` & `/admin`, HSTS over HTTPS; `youtube-nocookie.com` video embeds. |
| **Dependency CVEs** | Patched `starlette >= 1.10`, `urllib3 >= 2.8`, `@tanstack/react-start >= 1.170`, `vite >= 8.4`, `axios >= 1.13.5`, and latest `yt-dlp` — locked in `api/uv.lock` and `ui/package-lock.json` (`npm audit`: 0 vulnerabilities). |
| **Container isolation** | Multi-stage `uv` & Node 22 Dockerfiles running as non-root users with `HEALTHCHECK` probes; Navidrome mounts `/music` read-only. |
