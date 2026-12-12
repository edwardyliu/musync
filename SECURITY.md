# Security Policy & Homelab Hardening Guide

## Reporting a Vulnerability

If you discover a security vulnerability in MuSync, please do **not** open a public GitHub issue with exploit details. Report it privately to the repository maintainers via GitHub Security Advisories so a fix can be prepared before public disclosure.

---

## Built-In Security Controls

MuSync v1.0.0 is designed for exposure behind a TLS-terminating reverse proxy (e.g., Cloudflare + Nginx Proxy Manager) against untrusted internet traffic:

- **Family-Only Access (No Public Registration)**: Accounts can only be created by an administrator via CLI (`musync-api users create`) or short-lived, single-use admin invite tokens.
- **Strong Authentication & Mandatory TOTP 2FA**:
  - Passwords hashed with **Argon2id** (`time_cost=3`, `memory_cost=64 MiB`, `parallelism=4`) with timing-equalized unknown-user verification.
  - Per-account lockout (`5` consecutive wrong passwords → `15` min lockout) + per-challenge TOTP attempt cap (`5` wrong 6-digit codes invalidates the challenge token).
  - TOTP secrets encrypted at rest in SQLite with **Fernet** (`MUSYNC_SECRET_KEY`), RFC 6238 replay protection (`last_totp_step`), and 8 single-use SHA-256-hashed backup recovery codes.
  - Opaque 256-bit `HttpOnly`, `Secure`, `SameSite=Lax` session cookies stored SHA-256-hashed in SQLite with idle (`48h`) and absolute (`7d`) expiry and instant server-side revocation.
- **Anti-Abuse, CSRF & Payload Defenses**:
  - Memory-bounded sliding-window rate limiter honoring Cloudflare's `CF-Connecting-IP` header.
  - Origin verification on all state-changing API mutations (`POST`/`PUT`/`PATCH`/`DELETE`), 1 MB JSON payload ceiling (`413`), and strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow`, and `HSTS` headers.
  - The Origin check accepts configured `API_CORS_ORIGINS` plus the browser-facing host, which the UI proxy always overwrites into `X-Forwarded-Host` (cross-site pages cannot influence it).
  - Rate-limit client IPs prefer `CF-Connecting-IP`, then proxy-set `X-Real-IP`, and only then the (client-forgeable) first `X-Forwarded-For` hop.
- **Caching & Data Exposure**:
  - Every API response defaults to `Cache-Control: no-store`; the service worker never intercepts `/api/*` or cross-origin requests, so no authenticated data is ever written to Cache Storage.
  - SSR HTML, `sw.js` and the manifest are `no-cache`; only content-hashed `/assets/*` are cached long-term.
  - Signing out clears device-local search history and download alerts (shared family devices).
  - Subsonic token/salt query parameters are redacted from Navidrome error logs and messages.
- **UI Server Headers**: CSP with **no inline scripts**: SSR pages get a fresh 128-bit `script-src 'nonce-…'` per response (stamped on TanStack Start's hydration scripts and the theme bootstrap script), all other responses allow only same-origin script files. Also `object-src 'none'`, `frame-ancestors 'none'`, `worker-src 'self'`, artwork-CDN-only `img-src`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy`, HSTS behind HTTPS, and a 1 MB streamed-body cap on proxied API requests (including chunked uploads).
- **SSRF & Filesystem Isolation**:
  - `yt-dlp` source URLs reject non-HTTP(S) schemes and DNS-resolve-check against loopback, RFC 1918 private, and link-local/cloud metadata IPs.
  - Cover art fetches allow only vetted HTTPS music/video CDN hosts (`allow_redirects=False`, MIME check, 5 MB cap).
  - Destination paths assert `is_relative_to(music_root)` after cross-platform filename sanitization; downloads are capped at `500 MB` and concurrency-bounded.
- **Container Hardening**:
  - All containers run as non-root with `no-new-privileges:true` and `cap_drop: [ALL]`.
  - `musync-api` is never published on host ports (private Docker bridge only) and uses a bounded `noexec,nosuid` `/tmp` tmpfs.
  - `musync-ui` runs with a `read_only` root filesystem; `navidrome` mounts `/music` read-only.

---

## Recommended Homelab Deployment Hardening Checklist

1. **Firewall Host Ports**: Restrict host ports `3000` and `4533` so **only your Nginx Proxy Manager host** can reach them (or set `BIND_IP=127.0.0.1` in `.env` if NPM runs on the same server). Never port-forward `3000` or `4533` directly from your router to the internet.
2. **Cloudflare WAF Rules**:
   - Enable **Bot Fight Mode** and **SSL/TLS: Full (Strict)** in Cloudflare.
   - Add a free Cloudflare WAF rule blocking traffic to `musync.example.com` from countries outside your family's region (and optionally enable Cloudflare Access / Zero Trust if you want an extra perimeter gate).
3. **Strong Secrets**: Generate `MUSYNC_SECRET_KEY` with at least 48 random bytes (`openssl rand -base64 48`) and never commit `.env` to git.
4. **Keep `yt-dlp` & Base Images Patched**: Periodically rebuild containers (`docker compose build --no-cache && docker compose up -d`) and update `uv.lock` / `package-lock.json`.
