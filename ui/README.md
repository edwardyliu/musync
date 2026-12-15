# MuSync UI

TanStack Start + React 19 + Tailwind CSS v4 + shadcn/ui web application for MuSync v1.0.0.

See the root [README.md](../README.md) for setup and Docker deployment instructions, and [docs/DESIGN.md](../docs/DESIGN.md) for the complete architecture.

Contributor map, conventions, and PWA/iOS invariants: [AGENTS.md](../AGENTS.md).

## Quick Local Commands

```bash
npm ci
npm run dev                   # Vite dev server, proxies /api/* -> :8000
npm run check                 # typecheck + lint + tests
npm run build                 # vite build + sw.js + .br/.gz precompression
npm start                     # production server (server.mjs) on :3000
npm run generate:pwa-assets   # regenerate favicon, icons + iOS splash screens from public/icon.svg
```
