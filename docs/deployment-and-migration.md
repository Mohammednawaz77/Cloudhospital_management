# CloudHospital – Deployment & Server Migration Guide

## 1. Initial Deployment (Vercel + Managed PostgreSQL)

### Architecture
- **Frontend (`frontend/`)**: Vite + React SPA deployed to Vercel (`frontend/vercel.json`).
- **Backend (`backend/`)**: NestJS REST API (`api/v1`) deployable either as a Vercel Serverless Function (`backend/vercel.json` + `backend/api/index.ts`) or on a dedicated Node.js host (recommended for long-running/PDF workloads).
- **Database**: Managed PostgreSQL (e.g., Neon, Supabase, or AWS RDS in `ap-south-1` Mumbai for Indian hospital latency and data residency). Never connect Vercel Preview deployments to the Production patient database.

### Vercel Plan & Commercial Operations Note
- Vercel's free Hobby plan is restricted to non-commercial/personal use and has lower function execution/bandwidth limits. Commercial hospital operations require a paid Vercel Pro (or equivalent) plan and a managed PostgreSQL tier with automated daily backups and point-in-time recovery.

### Required Production Environment Variables
- **Backend**:
  - `DATABASE_URL`: Managed PostgreSQL pooled connection string (SSL enabled).
  - `NODE_ENV=production`
  - `CORS_ORIGIN=https://<your-frontend-domain>`
  - `SESSION_SECRET`: 64-character random hex string.
  - `SESSION_COOKIE_NAME=ch_sid`
  - `SESSION_TTL_HOURS=12`
  - `COOKIE_SECURE=true`
  - `COOKIE_SAME_SITE=none` (if frontend & backend are on different domains; use `lax` if under the same domain).
- **Frontend**:
  - `VITE_API_URL=https://<your-backend-domain>/api/v1`

### Initial Production Database Setup & Super Admin Bootstrap
1. Run Prisma migrations against production:
   ```bash
   cd backend
   npx prisma migrate deploy --schema=../database/schema.prisma
   ```
2. Run the one-time Super Admin bootstrap (set `BOOTSTRAP_ADMIN_USERNAME`, `BOOTSTRAP_ADMIN_PASSWORD` >= 12 chars, `BOOTSTRAP_ADMIN_NAME` temporarily):
   ```bash
   npx tsx ../database/bootstrap-admin.ts
   ```
3. Remove `BOOTSTRAP_ADMIN_*` environment variables after bootstrap. Do **not** run `seed.ts` in production.

---

## 2. Future Migration to Hospital's Own Linux Server

CloudHospital is containerized for portability under `deployment/`:
- `deployment/Dockerfile.frontend`
- `deployment/Dockerfile.backend`
- `deployment/docker-compose.yml`
- `deployment/nginx/nginx.conf`
- `deployment/backups/backup.sh` and `deployment/backups/restore.sh`

### 13-Step Server Migration Checklist
1. **Backup production database** from the cloud PostgreSQL provider (`pg_dump ... | gzip > cloudhospital_prod.sql.gz`).
2. **Export database** and verify checksum + non-empty SQL output.
3. **Transfer uploaded files** (if object storage is configured) to the new server's durable storage volume.
4. **Configure the new Ubuntu/Linux server**: install Docker Engine, Docker Compose plugin, UFW firewall (`80`, `443`, `22`), and TLS certificates (Let's Encrypt / Certbot) in front of Nginx.
5. **Restore database** onto the PostgreSQL container/instance using `deployment/backups/restore.sh cloudhospital_prod.sql.gz`.
6. **Configure environment variables** in `.env` on the server (`COOKIE_SECURE=true`, `COOKIE_SAME_SITE=lax`, `CORS_ORIGIN=https://<hospital-domain>`).
7. **Run migrations if required**: `docker compose -f deployment/docker-compose.yml exec backend npx prisma migrate deploy --schema=../database/schema.prisma`.
8. **Test authentication and all modules** (Super Admin, Receptionist, Doctor, Lab Tech, Lab Admin, Pharmacist, Inventory Manager, Accountant, Ward/Nursing Staff).
9. **Verify patient records and files** (counts, demographics, OPD/IPD history).
10. **Verify billing and historical documents** (appointment receipts, prescriptions, lab reports, discharge summaries).
11. **Obtain hospital approval** before switching live traffic.
12. **Switch DNS/traffic** to the hospital server IP.
13. **Monitor the new deployment** and retain the old cloud database read-only until hospital sign-off.
