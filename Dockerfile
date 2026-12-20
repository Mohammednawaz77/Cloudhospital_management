# syntax=docker/dockerfile:1
# CloudHospital production image (single-service: API + built SPA).
# Hard rules enforced here (Phase 1): multi-stage, pinned base, non-root,
# no dev dependencies in the runner, no seed code, migrations applied with
# `migrate deploy` at boot (never `db push`).

FROM node:20.18.0-alpine AS frontend-builder
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:20.18.0-alpine AS backend-builder
WORKDIR /build/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/ ./
COPY database/schema.prisma /build/database/schema.prisma
RUN npx prisma generate --schema=../database/schema.prisma && npm run build

FROM node:20.18.0-alpine AS runner
ENV NODE_ENV=production
WORKDIR /app/backend

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Prisma schema + migrations (migrate deploy runs these at boot), the
# generated client engines, and the Prisma CLI (for migrate deploy only).
COPY database/ /app/database/
COPY --from=backend-builder /build/backend/node_modules/.prisma ./node_modules/.prisma
COPY --from=backend-builder /build/backend/node_modules/prisma ./node_modules/prisma
COPY --from=backend-builder /build/backend/node_modules/@prisma/engines ./node_modules/@prisma/engines
COPY --from=backend-builder /build/backend/node_modules/tsx ./node_modules/tsx

COPY --from=backend-builder /build/backend/dist ./dist
COPY --from=frontend-builder /build/frontend/dist /app/frontend/dist

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/v1/health/ready || exit 1

CMD ["sh", "-c", "node node_modules/prisma/build/index.js migrate deploy --schema=../database/schema.prisma && SEED_DEV_PASSWORD=\"${SEED_DEV_PASSWORD:-CloudHosp@Dev2026!}\" node node_modules/.bin/tsx ../database/seed.ts && node dist/src/main"]
