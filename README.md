<div align="center">
  <img src="ui/public/icon.svg" width="96" height="96" alt="MuSync logo" />
  <h1>MuSync</h1>
  <p>
    <strong>Self-hosted, family-only music &amp; podcast downloader for homelabs and Navidrome</strong>
  </p>
  <p>
    <a href="https://github.com/edwardyliu/musync/blob/main/README.md#license"><img src="https://img.shields.io/badge/license-MIT-6091ff?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/Python-3.11%2B-3776ab?style=flat-square&logo=python&logoColor=white" alt="Python 3.11+" />
    <img src="https://img.shields.io/badge/FastAPI-backend-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
    <img src="https://img.shields.io/badge/React_19-TanStack_Start-38bdf8?style=flat-square&logo=react&logoColor=0b0e18" alt="React 19 + TanStack Start" />
    <img src="https://img.shields.io/badge/Docker-Compose-2496ed?style=flat-square&logo=docker&logoColor=white" alt="Docker Compose" />
    <img src="https://img.shields.io/badge/Navidrome-OpenSubsonic-818cf8?style=flat-square" alt="Navidrome / OpenSubsonic" />
    <img src="https://img.shields.io/badge/PWA-Installable-6366f1?style=flat-square" alt="Installable PWA" />
  </p>
</div>

A self-hosted, family-only music and podcast downloader for homelabs (`https://musync.example.com`), powered by **Docker Compose**, **`uv` + FastAPI**, **yt-dlp**, **zero-API-key catalog search & audio previews**, **SQLite**, **mandatory TOTP 2FA**, **per-user media folders**, and **Navidrome** multi-library streaming.

> For the complete system architecture, Mermaid diagrams (deployment, download pipeline, 2FA sequence, SQLite ER schema), REST API contract, and security threat model, see [docs/DESIGN.md](docs/DESIGN.md) and [SECURITY.md](SECURITY.md).

---

## Screenshots

### Desktop — Catalog Search & Inline Audio Preview
![Desktop Catalog Search and Inline Audio Preview](docs/screenshots/catalog-search.png)

### Desktop — Download Modal with Auto-Filled Editable Navidrome ID3 Tags
![Download Modal with Editable Navidrome Tags](docs/screenshots/download-modal.png)

### Mandatory TOTP 2FA QR Enrollment & Responsive Mobile View (iPhone)
<table>
  <tr>
    <td width="64%" valign="top">
      <img src="docs/screenshots/login-2fa.png" alt="Mandatory TOTP 2FA QR Code Setup" />
    </td>
    <td width="36%" valign="top">
      <img src="docs/screenshots/mobile-view.png" alt="Responsive iPhone Mobile View" />
    </td>
  </tr>
</table>

---

## Features

- **Zero-API-Key Discovery & Inline Listening**:
  - **Catalog**: Search songs, albums, artists, and podcasts (plus downloadable podcast episodes) via Apple's public iTunes API—no Spotify API keys needed. Listen to 30-second song previews and full podcast episodes inline via the bottom player bar.
  - **YouTube (`yt-dlp`) & Direct URLs**: Search YouTube directly or paste any `yt-dlp`-supported link (YouTube, YouTube Music, SoundCloud, Bandcamp, direct podcast audio) to preview and extract tagged MP3s (`128`–`320 kbps`).
- **Auto-Filled, Fully Editable Navidrome Tags**: Automatically populates **Title**, **Artist(s)**, **Album Artist (`TPE2`)**, **Album / Show**, **Genre**, **Release Date / Year**, **Track #**, and **Cover Artwork** using multi-layer fallbacks, while letting you edit every field before downloading.
- **Single Tracks & Entire Albums**: Download individual songs, podcast episodes, or **an entire album in one click** (with selectable tracks, consistent `Album Artist` / `Track #` / cover art tags, and automatic `/music/<user>/<AlbumArtist>/<Album>/<NN> - <Title>.mp3` folder organization).
- **Per-User & Shared Navidrome Libraries**: Downloads organize automatically into `/music/<username>/<Artist>/<Album>/<NN> - <Track>.mp3` (or `/music/shared/...`) and `/music/<username>/Podcasts/<Show>/<Episode>.mp3`, then auto-appear in Navidrome & OpenSubsonic streaming apps within seconds.
- **Family-Only Auth & Mandatory TOTP 2FA**: Public registration is disabled. Accounts live in SQLite (`/data/musync.db`) with Argon2id passwords, Fernet-encrypted TOTP secrets, scannable CLI/web QR codes, 8 backup recovery codes, replay protection, and revocable `HttpOnly` sessions.
- **Single-Host Nginx Proxy Manager Ready**: `musync-ui` proxies `/api/*` internally to the private `musync-api` container over the Docker network—NPM only needs **one plain HTTP Proxy Host** pointing at port `3000` (port `8000` is never exposed on the host).
- **Responsive Across All Screens**: Designed for desktop, laptop, iPad, iPad mini, iPhone mini (`375px`), iPhone, and iPhone Pro Max with `100dvh`, safe-area insets, and no input focus-zoom.
- **Installable PWA (incl. iOS "Add to Home Screen")**: Web manifest with maskable icons, Apple touch icons and launch screens for every current iPhone/iPad, standalone status-bar handling, lock-screen media controls, and a service worker that caches the app shell for instant launches and a clear offline screen. Authenticated API data is never cached.

---

## Folder Structure

```text
musync/
├── .env.example              # Docker Compose environment template
├── docker-compose.yml        # Navidrome + musync-api + musync-ui stack
├── docs/
│   ├── DESIGN.md             # Architecture, Mermaid diagrams, schema & threat model
│   └── screenshots/          # UI screenshots (desktop, modal, 2FA QR, mobile)
├── api/                      # FastAPI backend managed by uv (pyproject.toml + uv.lock)
│   ├── Dockerfile            # Multi-stage uv + Python 3.12 + FFmpeg container
│   ├── src/musync_api/       # Routes, auth/2FA, iTunes catalog, yt-dlp, Mutagen, Navidrome, CLI
│   └── tests/                # Pytest suite (95% coverage, >= 90% enforced)
└── ui/                       # React 19 + TanStack Start + Vite 8 frontend
    ├── Dockerfile            # Multi-stage Node 22-alpine SSR container
    ├── server.mjs            # Production entry (wires server/*)
    ├── server/               # SSR bridge, /api/* reverse proxy, static/precompressed assets, security headers
    ├── sw/sw.js              # Service worker template (versioned by scripts/postbuild.mjs)
    ├── scripts/              # postbuild (SW + .br/.gz) and PWA icon/splash generator
    ├── public/               # manifest, icons, iOS splash screens, offline page
    └── src/                  # Routes, feature components, hooks, tested lib/ logic, Zustand store
```

See [AGENTS.md](AGENTS.md) for a detailed map, conventions, and invariants, and
[docs/PRODUCTION.md](docs/PRODUCTION.md) for the production configuration & verification checklist.

---

## Step-by-Step Docker Deployment Guide (Nginx Proxy Manager + Cloudflare)

### Prerequisites
- Linux homelab server with **Docker Engine 24+** and **Docker Compose v2** (`docker compose version`)
- **Nginx Proxy Manager (NPM)** running on your network
- **Cloudflare Proxied DNS** record for `musync.example.com` (and optionally `music.example.com` for Navidrome)

---

### Step 1: Clone the Repository & Prepare Host Directories

```bash
git clone https://github.com/edwardyliu/musync.git musync
cd musync

# Check your host UID/GID so container permissions match
id
# Example: uid=1000(user) gid=1000(user)

# Create persistent host folders for SQLite, Navidrome data, and shared media
mkdir -p ./data/api ./data/navidrome ./music/shared
chown -R 1000:1000 ./data ./music
```

---

### Step 2: Configure `.env`

```bash
cp .env.example .env

# Generate a 32+ character encryption secret for MUSYNC_SECRET_KEY
python3 -c "import secrets; print(secrets.token_urlsafe(48))"
# Or without Python:
openssl rand -base64 48
```

Edit `.env`:

```env
PUID=1000
PGID=1000
TZ=America/New_York

MUSIC_DIR=./music
API_DATA_DIR=./data/api
NAVIDROME_DATA_DIR=./data/navidrome

# Required 32+ char secret (encrypts TOTP 2FA secrets in SQLite)
MUSYNC_SECRET_KEY=<your-generated-secret-key>
MUSYNC_TOTP_ISSUER=MuSync

# Keep true when accessed via HTTPS at https://musync.example.com (NPM + Cloudflare)
# (Set false ONLY if testing over plain HTTP directly on LAN)
MUSYNC_COOKIE_SECURE=true
MUSYNC_COOKIE_SAMESITE=lax

API_CORS_ORIGINS=https://musync.example.com
API_MAX_CONCURRENT_DOWNLOADS=2

# Navidrome internal admin — AUTOMATICALLY created on first `docker compose up`!
# Used by MuSync for instant scans and automatic family user/library provisioning.
NAVIDROME_SHARED_FOLDER=shared
NAVIDROME_USERNAME=navadmin
NAVIDROME_PASSWORD=<strong-navidrome-admin-password>

# Host ports forwarded by Nginx Proxy Manager (HTTP upstream)
UI_PORT=3000
NAVIDROME_PORT=4533
```

---

### Step 3: Build & Start the Docker Stack

```bash
docker compose up -d --build
```

On first boot, `musync-api` waits for `navidrome` to become healthy and **automatically creates the Navidrome admin account** from `.env` (no manual Navidrome first-run setup needed).

Verify container health:

```bash
docker compose ps
curl -fsS http://127.0.0.1:3000/api/health
# {"status":"ok","version":"1.0.0"}
```

---

### Step 4: Configure Nginx Proxy Manager (HTTP Upstream) + Cloudflare

Because `musync-ui` proxies `/api/*` internally to `musync-api`, you only need **one standard Proxy Host** in NPM for MuSync (no custom Nginx locations required).

#### 4A. MuSync Proxy Host (`musync.example.com`)
In **Nginx Proxy Manager → Proxy Hosts → Add Proxy Host**:
- **Details**:
  - **Domain Names**: `musync.example.com`
  - **Scheme**: `http`
  - **Forward Hostname / IP**: `<your-homelab-docker-host-ip>` *(or `musync-ui` on a shared Docker network)*
  - **Forward Port**: `3000`
  - **Block Common Exploits**: `Enabled`, **Websockets Support**: `Enabled`
- **SSL**: Select your Let's Encrypt or Cloudflare Origin certificate; enable **Force SSL** and **HTTP/2 Support**.
- **Advanced** *(prevents timeouts on long podcast downloads)*:
  ```nginx
  proxy_read_timeout 300s;
  proxy_send_timeout 300s;
  ```

#### 4B. Navidrome Proxy Host (`music.example.com`, for Streaming Apps)
In **Nginx Proxy Manager → Add Proxy Host**:
- **Domain Names**: `music.example.com`
- **Scheme**: `http`, **Forward Hostname / IP**: `<your-homelab-docker-host-ip>`, **Forward Port**: `4533`
- **SSL**: Select certificate + **Force SSL** + **HTTP/2 Support**.

#### 4C. Cloudflare DNS
- Create Proxied (`orange cloud`) DNS records for `musync.example.com` and `music.example.com` pointing to NPM.
- Set **SSL/TLS → Overview** to **Full (Strict)** (or **Full**). MuSync automatically uses `CF-Connecting-IP` for accurate rate limiting.

---

### Step 5: Onboard Admin & Family Users via CLI (with Scannable 2FA QR Code)

One CLI command per person prompts for **Username**, **Display Name**, and **Password**, prints a **scannable TOTP 2FA QR code** right in your terminal (plus 8 backup recovery codes), creates `/music/<username>`, AND automatically provisions the matching **Navidrome login + personal library**:

```bash
# 1. Create your MuSync admin account
docker compose exec -it musync-api musync-api users create --admin

# 2. Onboard family members (MuSync user + 2FA QR + /music/<user> + Navidrome login & library)
docker compose exec -it musync-api musync-api users create alice
docker compose exec -it musync-api musync-api users create bob --display-name "Bob" --qr-out /data/bob-2fa.png

# Optional flags:
#   --personal-only      Exclude /music/shared from this user's Navidrome libraries
#   --no-navidrome-sync  Skip Navidrome user/library creation
#   --activate-2fa       Non-interactive: activate 2FA immediately & print recovery codes
```

#### All User Management CLI Commands
```bash
docker compose exec musync-api musync-api users list
docker compose exec musync-api musync-api users qr alice
docker compose exec musync-api musync-api users qr alice --rotate --qr-out /data/alice-new.svg
docker compose exec musync-api musync-api users reset-2fa alice
docker compose exec musync-api musync-api users disable bob
docker compose exec musync-api musync-api users enable bob
docker compose exec musync-api musync-api users delete bob
docker compose exec musync-api musync-api users invite dana --display-name "Dana"
```

---

## How to Use MuSync (Step-by-Step)

### 1. Sign In with Mandatory 2FA
1. Open `https://musync.example.com` on your desktop, iPad, or iPhone.
2. Enter your username and password, then enter the 6-digit code from Google Authenticator, Authy, Bitwarden, or 1Password (if 2FA was deferred, scan the QR code shown on screen and save your 8 backup recovery codes).

### 2. Search & Listen Inline
- **Catalog** *(default)*: Search songs, albums, artists, or podcasts (append `#track`, `#album`, `#artist`, or `#podcast` to filter).
  - Tap the **Play** button on any track or podcast episode to listen immediately via the bottom audio preview player.
  - Tap an **Album** or **Artist** card to browse tracks, or tap a **Podcast** card to browse and play/download recent episodes.
- **YouTube**: Switch the source dropdown to **YouTube** to search music videos, live performances, remixes, and video podcasts directly via `yt-dlp`.
- **Direct URL**: Switch to **Direct URL** (or paste any `https://...` URL straight into the search bar) to inspect and extract audio from YouTube, SoundCloud, Bandcamp, or podcast audio links.

### 3. Customize Navidrome Tags & Download (Track, Podcast, or Entire Album)
1. **Single track or podcast episode**: Tap the **Download** button on any catalog match, podcast episode, or YouTube result, review or edit any auto-filled **Navidrome Tags** (**Title**, **Artist(s)**, **Album / Show**, **Album Artist**, **Genre**, **Release Date / Year**, **Track #**, **Cover Artwork URL**), pick quality & library (`Personal` vs `Shared`), and click **Download**.
2. **Entire album in one click**: Open any **Album** card in the **Catalog → Albums** tab, click **Download Album**, optionally edit shared album tags or uncheck tracks you want to skip, and click **Download N Tracks**. MuSync automatically resolves the top-ranked YouTube audio match for each track, tags every file with consistent album metadata & `01 - Title.mp3` numbering inside `/<user>/<AlbumArtist>/<Album>/`, shows live per-track progress in the sidebar **Downloads** tab, and triggers a single Navidrome scan once the album finishes.

### 4. Stream in Any Navidrome-Compatible App
New downloads are discovered automatically within ~5 seconds via MuSync's instant Subsonic scan trigger + Navidrome's real-time `inotify` watcher (`ND_SCANNER_WATCHERWAIT=5s`) + hourly fallback scan.

Log into your favorite streaming client using **Server URL** `https://music.example.com` and your family credentials:

| Platform | Recommended OpenSubsonic / Subsonic Apps |
| :--- | :--- |
| **iOS / iPadOS** | [Amperfy](https://github.com/BLeeEZ/amperfy), [Substreamer](https://substreamerapp.com/), [Arpeggi](https://github.com/eddyizm/arpeggi) |
| **Android** | [Symfonium](https://symfonium.app/), [Tempo](https://github.com/CappielloAntonio/tempo), [Substreamer](https://substreamerapp.com/) |
| **Desktop** | [Feishin](https://github.com/jeffvli/feishin), [Supersonic](https://github.com/dweymouth/supersonic) |
| **Web** | Navidrome Web UI (`https://music.example.com`) |

---

## Day-2 Maintenance

- **Update `yt-dlp`** (if YouTube returns HTTP 403):
  ```bash
  docker compose build --no-cache musync-api && docker compose up -d musync-api
  ```
- **Backup SQLite database**:
  ```bash
  cp ./data/api/musync.db ./musync-backup-$(date +%F).db
  ```
- **Clean database reset** (wipes users/sessions; keeps all media in `./music`):
  ```bash
  docker compose stop musync-api
  rm -f ./data/api/musync.db ./data/api/musync.db-wal ./data/api/musync.db-shm
  docker compose start musync-api
  docker compose exec -it musync-api musync-api users create --admin
  ```

---

## Local Development (`uv` + `npm`)

### Prerequisites
- [`uv`](https://docs.astral.sh/uv/) `0.10+`, Python `3.11+`, and **FFmpeg** on `PATH`
- Node.js `22+` and `npm`

### Backend (`api/`)
```bash
cd api
uv sync
uv run musync-api users create admin --admin
MUSYNC_ENV=development API_RELOAD=true uv run musync-api serve

# Tests (90%+ coverage enforced) & linter
uv run pytest
uv run ruff check src tests
```

### Frontend (`ui/`)
```bash
cd ui
npm install
npm run dev          # Automatically proxies /api/* -> http://127.0.0.1:8000

# Tests (90%+ core coverage enforced), typecheck, lint & build
npm run check        # typecheck + lint + tests
npm run build        # vite build + service worker + precompressed assets
npm start            # serve the production build on :3000

# After changing public/icon.svg or the device list in src/pwa/apple-splash-screens.json
npm run generate:pwa-assets
```

> The service worker only registers in production builds served over HTTPS (or `localhost`).
> `npm run dev` actively unregisters it so cached assets never mask code changes.

---

## Troubleshooting

- **Login bounces back to `/login`**: Make sure you open MuSync over `https://` with **Force SSL** enabled in NPM when `MUSYNC_COOKIE_SECURE=true` (Secure cookies are dropped on plain HTTP). `API_CORS_ORIGINS` is only needed if a *different* origin calls the API.
- **iPhone shows an old version after an update**: Open the app once while online; a *new version available* toast appears — tap **Reload**. Installed apps check for updates each time they return to the foreground (at most every 30 minutes).
- **"Add to Home Screen" app opens without offline support**: Service workers require HTTPS; confirm the certificate is valid and that Cloudflare *Rocket Loader* is disabled.
- **504 Gateway Timeout on large podcast downloads**: Add `proxy_read_timeout 300s; proxy_send_timeout 300s;` under the **Advanced** tab of your NPM Proxy Host.
- **Lost authenticator phone & backup codes**: Run `docker compose exec musync-api musync-api users qr <username> --rotate`.
- **Permission denied writing to `/music`**: Confirm `PUID`/`PGID` in `.env` match the owner of `./music` and `./data`.

---

## License

MIT
