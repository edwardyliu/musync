# AGENTS.md — MuSync contributor & coding-agent guide

Start here before changing code. It covers where things live, how to verify a change,
and the invariants that are easy to break by accident. Architecture detail lives in
[docs/DESIGN.md](docs/DESIGN.md), deployment in [docs/PRODUCTION.md](docs/PRODUCTION.md).

## Repository map

```text
api/                     FastAPI backend (Python 3.11+, uv)
  src/musync_api/
    server.py            App factory: middleware, exception mapping, routers
    cli.py               `musync-api` CLI (serve, users create/qr/invite/...)
    configs/             pydantic-settings: api.py (API_*), auth.py (MUSYNC_*), navidrome.py (NAVIDROME_*)
    api/                 HTTP layer: dependencies.py (DI + rate limit + client IP), middleware.py, routes/
    services/            Business logic: auth (2FA, sessions), catalog/itunes, download/youtube, metadata, navidrome
    models/              Pydantic request/response schemas (the wire contract)
    db/sqlite.py         WAL-mode SQLite repository
  tests/                 pytest (coverage >= 90% enforced)

ui/                      React 19 + TanStack Start/Router/Query + Tailwind v4 + shadcn/ui
  server.mjs             Production entry: wires server/* into node:http
  server/                Production server modules (unit-tested in server/__tests__)
    app.mjs              Router: /healthz → /api/* proxy → static files → SSR
    api-proxy.mjs        Streaming reverse proxy to the private API container
    static.mjs           dist/client serving (.br/.gz negotiation, ETags, traversal guard)
    headers.mjs          CSP + security headers + per-path Cache-Control
    ssr.mjs              Node ↔ TanStack Start fetch-handler bridge
  sw/sw.js               Service worker template (postbuild injects build id + precache list)
  scripts/
    postbuild.mjs        Emits dist/client/sw.js, precompresses assets (runs in `npm run build`)
    generate-pwa-assets.mjs  Regenerates favicon.ico, PWA/Apple icons + iOS splash PNGs from public/icon.svg
  public/                Static files copied verbatim (manifest, icons, splash/, offline.html)
  src/
    app/                 File-based routes: __root.tsx (document head, PWA meta), index, login, invite
    router.tsx           Router factory (default error component)
    components/
      ui/                shadcn primitives (generated style; keep edits minimal)
      app/               App shell: providers, theme toggle, offline banner, PWA manager, status pages
      auth/              AuthGuard/useAuth, TOTP enrollment, auth card layout
      player/            Shared <audio> preview provider + bottom bar (+ Media Session)
      modals/            Download (track/album), download details, family admin, video player
      panels/search/     Search form + results; catalog/ holds tabs, rows, tiles, drill-down views
      panels/sidebar/    Downloads/history sidebar + mobile sheet
    hooks/               Reusable React hooks (online status, clipboard, library scan, tracked download)
    lib/                 Framework-free logic (unit-tested): api client, media/metadata mappers,
                         query keys/client, search-param parsers, download history, PWA helpers
    pwa/                 iOS splash-screen config (JSON) + head-link builder
    store/useStore.ts    Zustand store persisted to localStorage (device-local data only)
    types/index.ts       Wire types mirroring api/src/musync_api/models
```

## Commands

| Task | API (`cd api`) | UI (`cd ui`) |
| --- | --- | --- |
| Install | `uv sync` | `npm ci` |
| Dev server | `MUSYNC_ENV=development uv run musync-api serve` | `npm run dev` (proxies `/api` → `:8000`) |
| Tests | `uv run pytest` | `npm run test` |
| Lint / types | `uv run ruff check src tests` | `npm run lint` · `npm run typecheck` |
| Everything | — | `npm run check` |
| Production build | `docker compose build musync-api` | `npm run build` then `npm start` |
| Regenerate icons/splash | — | `npm run generate:pwa-assets` (commit the PNGs) |

Run the relevant tests + lint before finishing any change. UI coverage thresholds apply to
`src/lib`, `src/store`, `src/pwa`; keep new logic there (pure functions) so it stays testable.

## Conventions

- **Where logic goes.** Components render and wire events. Mapping, validation, and fallbacks
  belong in `src/lib/*` as pure functions with tests (see `lib/media.ts`, `lib/metadata.ts`).
- **Server state vs local state.** Anything the API owns goes through TanStack Query with keys
  from `lib/query-keys.ts` (never inline key arrays). Zustand is only for device-local UI data.
- **Wire types.** `src/types/index.ts` mirrors the Pydantic models; field names stay snake_case.
  Change both sides together.
- **Imports.** Use the `@/` alias. Feature folders own their sub-components; `components/ui`
  stays generic.
- **Comments.** Explain *why* (constraints, browser quirks, security reasons), not *what*.

## Invariants — do not break

1. **The service worker never touches `/api/*` or cross-origin requests.** API responses are
   private and `Cache-Control: no-store`; caching them would leak data between accounts and
   break multi-minute downloads. Only hashed `/assets/*`, shell files, and page HTML are cached.
2. **`sw.js`, `manifest.webmanifest`, `*.html` and SSR HTML are `no-cache`**; `/assets/*` are
   immutable. Changing `server/headers.mjs#cacheControlFor` affects update delivery.
3. **Bump nothing by hand in `sw/sw.js`.** The build id is content-derived by
   `scripts/postbuild.mjs`; keep the two placeholders intact or the build fails.
4. **Network failure ≠ signed out.** `AuthGuard` shows an offline screen for network errors and
   only redirects to `/login` on a real unauthenticated response. Keep that distinction
   (`isNetworkError` in `lib/utils.ts`).
5. **iOS inputs must render at ≥16px** or Safari zooms on focus. `globals.css` enforces this for
   coarse pointers; don't override it with `!text-*` on inputs. Never add
   `maximum-scale`/`user-scalable=no` to the viewport.
6. **Edge-anchored UI must use the safe-area utilities** (`.safe-top/.safe-bottom/.safe-x/.safe-left`)
   because the viewport uses `viewport-fit=cover`. Full-height layouts use `h-dvh`/`min-h-dvh`,
   never `h-screen`/`100vh`.
7. **The API is never published on the host.** The UI proxies `/api/*`; the proxy always
   overwrites `X-Forwarded-Host`, which the API's CSRF Origin check relies on.
8. **No secrets in logs.** Subsonic auth uses replayable token/salt query params; log
   `redact_secrets(str(exc))` (see `services/navidrome.py`), never raw `requests` exceptions.
9. **Search params are untrusted.** Route `validateSearch` functions (`lib/search-params.ts`) must
   be total: fall back to defaults, never throw.
10. **No inline scripts without the CSP nonce.** `script-src` has no `'unsafe-inline'`: SSR HTML
    gets a fresh nonce per request (`server/ssr.mjs` → request context → `src/router.tsx`
    `ssr.nonce`). Anything that renders an inline `<script>` must take
    `useRouter().options.ssr?.nonce` (as `components/app/providers.tsx` does for next-themes).
    Never cache SSR HTML in a shared cache: its nonce would be reused across users.

## Known follow-ups

- `axios` (~13 KB gzip) could be replaced by `fetch` to slim the shared framework chunk.
- `api/src/musync_api/services/auth.py` (~800 lines) would benefit from splitting into
  sessions / TOTP / invites modules.
