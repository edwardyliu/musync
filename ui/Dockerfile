# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder

WORKDIR /app

ARG VITE_API_URL=/api
ENV VITE_API_URL=${VITE_API_URL}

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# vite build + scripts/postbuild.mjs (service worker injection & .br/.gz precompression)
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runtime

LABEL org.opencontainers.image.title="MuSync UI" \
      org.opencontainers.image.description="Self-hosted family music & podcast downloader web app for Navidrome" \
      org.opencontainers.image.source="https://github.com/edwardyliu/musync" \
      org.opencontainers.image.licenses="MIT"

WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0

COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/server.mjs ./server.mjs
COPY --from=builder --chown=node:node /app/server ./server
COPY --from=builder --chown=node:node /app/package.json ./package.json

USER node

EXPOSE 3000

# /healthz is answered without SSR or upstream calls (cheap liveness probe)
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -q --spider http://127.0.0.1:3000/healthz || exit 1

CMD ["node", "server.mjs"]
