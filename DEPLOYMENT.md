# CloudHospital — Architecture & Deployment Report

Production-readiness pass for the CloudHospital HMS/ERP (NestJS + Prisma + PostgreSQL backend, React/Vite frontend).
This document describes the current architecture, the target **Hostinger VPS** deployment, and the items that require
explicit approval before they are applied.

---

## 1. Architecture (current)

Single-service deployment. One Node process serves both the JSON API and the built frontend.

```
                         ┌──────────────────────────────┐
   Browser  ── HTTPS ──▶ │  Nginx (TLS, reverse proxy)   │
                         └───────────────┬──────────────┘
                                         │  proxy_pass localhost:3000
                         ┌───────────────▼──────────────┐
                         │  NestJS  (node dist/src/main) │
                         │  • global prefix /api/v1      │
                         │  • express.static(../frontend │
                         │    /dist) + SPA fallback      │
                         │  • OPD auto-close interval    │
                         └───────────────┬──────────────┘
                                         │  Prisma 6
                         ┌───────────────▼──────────────┐
                         │  PostgreSQL (Neon cloud,      │
                         │  pgbouncer; or VPS-local)     │
                         └──────────────────────────────┘
```

Key facts verified in code:

- `backend/src/main.ts` — `setGlobalPrefix('api/v1')`, serves `../frontend/dist` via `express.static` with an
  `index.html` SPA fallback, then `app.listen(PORT)`.
- `backend/package.json` — `start:prod` = `node dist/src/main`; `postinstall` runs `prisma generate`.
- `frontend/package.json` — `build` = `tsc -b && vite build` → `frontend/dist`.
- Auth: opaque session token, SHA-256 hashed server-side, HttpOnly `ch_sid` + readable `ch_csrf`, argon2id,
  lockout, audit, RBAC. CSRF via `X-CSRF-Token` header (auto-sent by `frontend/src/services/api.ts`).
- Background work: OPD visit auto-close runs on an in-process interval (requires a **persistent** Node process —
  not serverless, not shared hosting).

No WebSockets. No server-side file storage dependency (reports/PDFs generated on demand).

---

## 2. Hostinger target

Hostinger **shared hosting cannot run this app** (no persistent Node, no long-running process, no outbound DB
pooling guarantees). The correct Hostinger product is a **VPS** (KVM 2 / KVM 4) with:

| Requirement        | Minimum            | Notes                                             |
|--------------------|--------------------|---------------------------------------------------|
| OS                 | Ubuntu 22.04/24.04 | LTS                                               |
| Node.js            | 20 LTS             | `nodesource` or `nvm`                             |
| PostgreSQL         | 14+                | VPS-local, **or** keep Neon (external)            |
| Process manager    | systemd or pm2     | keeps `node dist/src/main` alive, restart on boot |
| Reverse proxy / TLS| Nginx + Certbot    | terminates HTTPS, proxies to `127.0.0.1:3000`     |
| RAM                | 2 GB+              | 4 GB recommended (Postgres + Node + build)        |

### 2.1 First-time server setup

```bash
# Node 20 + build tools
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs nginx postgresql postgresql-contrib
sudo npm i -g pm2

# App
git clone <repo> /opt/cloudhospital && cd /opt/cloudhospital
cd backend && npm ci && npm run build
cd ../frontend && npm ci && npm run build
cd ../backend && npm run prisma:generate
```

### 2.2 Environment (`.env` at repo root — never commit real secrets)

```
NODE_ENV=production
PORT=3000
CORS_ORIGIN=https://your-domain
DATABASE_URL=postgresql://user:pass@127.0.0.1:5432/cloudhospital?schema=public
SESSION_SECRET=<64+ random bytes>
SESSION_COOKIE_NAME=ch_sid
SESSION_TTL_HOURS=12
COOKIE_SECURE=true
VITE_API_URL=/api/v1
```

`COOKIE_SECURE=true` requires HTTPS (Nginx + Certbot). `CORS_ORIGIN` = the public site origin.

### 2.3 Process + proxy

```ini
# /etc/systemd/system/cloudhospital.service
[Service]
WorkingDirectory=/opt/cloudhospital/backend
ExecStart=/usr/bin/node dist/src/main
Restart=always
EnvironmentFile=/opt/cloudhospital/.env
```

```nginx
server {
  listen 80; server_name your-domain;
  location / { proxy_pass http://127.0.0.1:3000; proxy_set_header Host $host; }
}
```
Then `sudo certbot --nginx` for TLS.

### 2.4 Migrate + seed (one-time, with approval)

```bash
cd /opt/cloudhospital/backend
npm run prisma:migrate      # or: npx prisma migrate deploy --schema=../database/schema.prisma
npm run prisma:seed         # dev seed only — change default passwords immediately
```

### 2.5 Redeploy after code changes

```bash
cd /opt/cloudhospital && git pull
cd backend && npm ci && npm run build
cd ../frontend && npm ci && npm run build
pm2 restart cloudhospital      # or: sudo systemctl restart cloudhospital
```

---

## 3. Verification performed this pass

- Backend `npx tsc --noEmit` — clean.
- Frontend `npm run build` — clean (`LaboratoryPage` ≈ 23.9 kB).
- End-to-end lab lifecycle (as `labadmin01`): create order → collect sample → enter 3 parameters →
  submit for verification → verify → `report.pdf` (2591 bytes). All 2xx.
- Lab finance endpoints (as `accountant01`): `finance/summary` returns totals; `orders.csv`,
  `test-wise.csv`, `invoices.csv` all `text/csv`.
- Auth: remember-me persistent vs session cookie, logout → `/login`, ME 200→401 after logout (earlier pass).
- Pharmacy over-stock guard → 400; medicine search → 1 result (earlier pass).

---

## 4. Items requiring explicit approval (NOT applied)

1. **DB schema migration — `LabCategory.isActive`.** The catalogue UI offers category activate/deactivate, but
   `LabCategory` has no `isActive` column. Adding it is a Prisma migration against the live Neon DB.
   → Approve migration, or the category toggle stays UI-only.
2. **Database backups.** No automated backup is configured for the Neon/Postgres data. Recommend enabling Neon
   point-in-time restore or a scheduled `pg_dump` cron on the VPS.
3. **Provider / hosting decision.** This report targets a Hostinger **VPS**. If the intent is to move off Neon to
   VPS-local Postgres, that is a data-migration step requiring approval. No DB/provider change has been made.
4. **Seed credentials in production.** `database/seed.ts` creates known default passwords. Production must rotate
   them (or skip seed) — confirm before first prod deploy.

No migrations, provider switches, or secret changes were performed without approval.