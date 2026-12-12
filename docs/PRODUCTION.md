# Production Readiness: Manual Configuration & Verification Checklist

This complements the step-by-step deployment in the [README](../README.md). It lists the
settings MuSync cannot configure for you, and a checklist to run against every production
build before (and after) you roll it out.

---

## 1. Manual configuration (outside this repository)

### TLS / HTTPS (required)

Service workers, "Add to Home Screen" offline support, the Clipboard API, and `Secure`
session cookies only work in a **secure context**. Plain `http://<lan-ip>:3000` still serves
the app, but without offline support or installability.

- Terminate TLS at Nginx Proxy Manager (Let's Encrypt) or use a Cloudflare Origin Certificate.
- NPM Proxy Host → **SSL**: enable **Force SSL**, **HTTP/2 Support**, and **HSTS Enabled**.
- Keep `MUSYNC_COOKIE_SECURE=true` in `.env`.

### Nginx Proxy Manager

Proxy Host `musync.example.com` → `http://<docker-host>:3000`:

- **Websockets Support**: on. **Block Common Exploits**: on.
- **Advanced** tab:

  ```nginx
  # Long podcast/album downloads keep a request open for minutes.
  proxy_read_timeout 300s;
  proxy_send_timeout 300s;
  ```

  NPM already sends `X-Real-IP` (which the API prefers over the client-forgeable first
  `X-Forwarded-For` hop) and leaves the UI's pre-compressed `Content-Encoding: br` responses
  untouched, so no other directives are needed.

- Do **not** add custom `Cache-Control` / `add_header` rules for `/sw.js`,
  `/manifest.webmanifest`, or HTML. The UI server sets the correct headers per path.

### Cloudflare (if proxied)

- **SSL/TLS → Overview**: *Full (strict)*.
- **Speed → Optimization**: turn **off** *Rocket Loader*. It rewrites and defers every
  `<script>` tag on the page, which is known to break module-based React apps and can strip
  the per-request CSP nonce from inline scripts.
- **Scrape Shield → Email Address Obfuscation**: optional; turning it off is recommended.
  MuSync's pages contain no email addresses, so it protects nothing. It does rewrite the HTML
  on the fly, which would cause React hydration mismatches if an address ever appeared in
  server-rendered markup. (Its decoder script loads from `/cdn-cgi/` on your own domain, which
  `script-src 'self'` allows, so it does not trip the CSP.)
- **Caching**: leave *Respect Existing Headers*. Do not create "Cache Everything" rules for
  `musync.example.com`; HTML and `/sw.js` must reach the origin on every navigation (they
  are `no-cache`), while `/assets/*` is already `immutable`.
- Optional: WAF country allowlist + Bot Fight Mode (see [SECURITY.md](../SECURITY.md)).

### DNS & host firewall

- Proxied A/AAAA (or CNAME) records for `musync.example.com` and `music.example.com`.
- Restrict host ports `3000`/`4533` to the NPM host (or set `BIND_IP=127.0.0.1` in `.env`).
  Never port-forward them from the router.

### Environment

- `MUSYNC_SECRET_KEY`: ≥ 48 random bytes (`openssl rand -base64 48`). Back it up; losing it
  invalidates every enrolled authenticator.
- `API_CORS_ORIGINS`: optional for the standard single-host setup. Same-origin requests through
  the bundled UI proxy are recognised via `X-Forwarded-Host`. Set it only if another origin
  (e.g. a separate dev UI) must call the API with cookies.
- `API_TRUST_PROXY_HEADERS=true` (compose default) only when the API sits behind the bundled
  UI proxy and NPM/Cloudflare, as in `docker-compose.yml`.

### iOS installation (per family member)

1. Open `https://musync.example.com` in **Safari** (iOS only installs home-screen web apps from
   Safari, or from other browsers on iOS 16.4+ via the share sheet).
2. Share → **Add to Home Screen** → Add.
3. Launch from the home screen once while online so the service worker caches the app shell.

The installed app keeps its own cookie jar, separate from Safari, so users sign in once more
inside the installed app. Home-screen apps are exempt from Safari's 7-day storage eviction,
and MuSync additionally requests persistent storage when launched standalone.

---

## 2. Production build verification checklist

### Automated (run in CI or locally)

```bash
cd api && uv sync && uv run ruff check src tests && uv run pytest
cd ui  && npm ci && npm run check && npm run build
```

- [ ] API tests pass with coverage ≥ 90 %; ruff clean.
- [ ] UI typecheck, lint, and tests pass (coverage thresholds enforced by Vitest).
- [ ] `npm run build` prints `postbuild: sw.js build <id> (N precached URLs), M precompressed files`.

### Container & headers (after `docker compose up -d --build`)

```bash
curl -fsS http://127.0.0.1:3000/healthz                      # → ok
curl -fsS http://127.0.0.1:3000/api/health                   # → {"status":"ok",...}
curl -sI https://musync.example.com/ | grep -iE 'content-security|strict-transport|cache-control|cross-origin'
curl -sI https://musync.example.com/sw.js | grep -iE 'cache-control|service-worker-allowed'
curl -sI -H 'Accept-Encoding: br' https://musync.example.com/assets/<any>.js | grep -iE 'content-encoding|cache-control'
curl -sI https://musync.example.com/api/auth/me | grep -i cache-control
```

- [ ] `docker compose ps` shows all three services **healthy**.
- [ ] HTML: `Cache-Control: no-cache`, CSP present with `script-src 'self' 'nonce-…'` (no
      `'unsafe-inline'`, a different nonce on every request), `Strict-Transport-Security` over HTTPS.
- [ ] `/sw.js`: `Cache-Control: no-cache`, `Service-Worker-Allowed: /`.
- [ ] `/assets/*`: `Cache-Control: public, max-age=31536000, immutable`, `Content-Encoding: br`.
- [ ] `/api/*`: `Cache-Control: no-store`.
- [ ] Port 8000 is **not** reachable from outside the Docker network.

### Browser (desktop Chrome/Edge DevTools)

- [ ] **Application → Manifest**: no errors; "any" and "maskable" icons shown; installable.
- [ ] **Application → Service Workers**: `/sw.js` activated, scope `/`.
- [ ] **Application → Cache Storage**: `musync-static-<id>` holds `/assets/*` + shell files, and no
      `/api/` entries anywhere.
- [ ] Sign in (password → TOTP), search the catalog, play a preview, download one track.
- [ ] **Network → Offline** + reload: the app shell loads and shows *Can't reach MuSync* (no
      redirect to `/login`); an unvisited route shows the offline page.
- [ ] Deploy a new build while a tab is open: the *new version available* toast appears and
      **Reload** activates it; old `musync-*` caches are removed.
- [ ] Console has no CSP violations or React errors.

### iPhone (Safari, installed to Home Screen)

- [ ] Launch screen shows the dark splash with the MuSync icon (no white flash).
- [ ] Status bar/Dynamic Island area: content is not hidden under it; header background
      extends behind it; clock is legible in both dark and light theme.
- [ ] Home indicator: the audio preview bar and sidebar footer sit above it.
- [ ] Landscape: content clears the notch side (left/right safe areas).
- [ ] Tapping any text field does **not** zoom the page; the download dialog stays above the
      keyboard and scrolls internally.
- [ ] No rubber-band bounce of the whole app at list ends; lists scroll smoothly.
- [ ] A YouTube preview plays inline (not forced fullscreen); a 30 s preview shows lock-screen
      controls (Media Session).
- [ ] Airplane mode → relaunch: offline screen, not the login form. Back online → *Try again*
      recovers without signing in again.
- [ ] Settings → Safari → Advanced → Website Data shows MuSync storage persisted after a week of
      normal use.
