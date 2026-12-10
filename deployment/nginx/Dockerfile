# Phase 2: nginx serves the built SPA directly (gzip, immutable asset
# caching, security headers); only /api/ is proxied to the app.
# Brotli is not included in the stock nginx:alpine image (would need a
# custom module build) — gzip is used; revisit if payloads demand it.
# Build context: repo root (see docker-compose.prod.yml).

FROM node:20.18.0-alpine AS frontend-builder
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM nginx:1.27-alpine
COPY deployment/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY deployment/nginx/prod.conf /etc/nginx/conf.d/default.conf
COPY --from=frontend-builder /build/dist /usr/share/nginx/html
EXPOSE 80 443
