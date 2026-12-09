# CloudHospital — RUNBOOK

Operational procedures for deployment, rollback, backup/restore and
incident response. Companion: `docs/PRODUCTION_READINESS.md` (audit),
`ARCHITECTURE.txt` (system design).

## 1. Topology (production)

```
Internet ──HTTPS──▶ Nginx (TLS, deployment/nginx/prod.conf)
                      │
                      ▼
              app container (single service, :3000)
              ├─ NestJS API  /api/v1/*
              └─ Built SPA   frontend/dist (Express static, SPA fallback)
                      │
                      ▼
              PostgreSQL (Neon managed by default; VPS-local via
              --profile local-db in deployment/docker-compose.prod.yml)
```

## 2. Deploy (VPS)

```bash
git pull
# secrets live in deployment/.env.docker (never committed)
docker compose -f deployment/docker-compose.prod.yml build
docker compose -f deployment/docker-compose.prod.yml up -d app
docker compose -f deployment/docker-compose.prod.yml ps   # health: starting -> healthy
```

Boot sequence inside the app container: `prisma migrate deploy`
(additive migrations only) → `node dist/src/main`. **Never** `db push`
or `migrate reset` outside a disposable database.

Render: same Dockerfile, `healthCheckPath: /api/v1/auth/csrf` (render.yaml).

## 3. Rollback

1. Stop the new release: `docker compose -f deployment/docker-compose.prod.yml stop app`
2. Check out the previous image/commit and rebuild (`git checkout <prev-sha>`, build, up).
3. **Migrations are forward-only.** If the bad release applied a migration,
   restore the DB from the pre-deploy backup (§5) instead of downgrading code
   alone. Additive migrations are designed so old code keeps working on the
   new schema (new columns are nullable/defaulted) — code rollback first,
   DB restore only if data integrity is in question.

## 4. Backups

Nightly (compose `backup` profile):

```bash
docker compose -f deployment/docker-compose.prod.yml --profile backup up -d backup
```

- `deployment/backups/backup.sh`: `pg_dump | gzip | openssl enc -aes-256-cbc -pbkdf2`
  with `BACKUP_PASSPHRASE`, 30-day retention (`BACKUP_RETENTION_DAYS`).
- Node alternative (proven in the Phase 1 drill; records a `BackupLog` row):
  `BACKUP_PASSPHRASE=… npx tsx scripts/backup.ts` (AES-256-GCM).
- **RPO ≤ 24h, RTO ≤ 4h.** Store the passphrase offline, never in the repo.
  Copy dumps off-box (object storage / second machine) weekly.

## 5. Restore

Drill-proven Node path (refuses non-empty targets):

```bash
BACKUP_PASSPHRASE=… RESTORE_DATABASE_URL=postgresql://… \
  npx tsx scripts/restore.ts deployment/backups/cloudhospital_<ts>.json.enc
# then verify:
npx tsx scripts/frozen-baseline.ts --verify   # counts/checksums vs docs/baselines/
```

Shell path (pg_dump archives): `CONFIRM_RESTORE=YES RESTORE_DATABASE_URL=… BACKUP_PASSPHRASE=… deployment/backups/restore.sh <file.sql.gz.enc>`
(takes a pre-restore safety dump first, restores in a single transaction).
**Drill quarterly on a disposable database and record the result here.**

Last drill: 2026-12-09 (Phase 1) — Neon prod backup (796 rows) restored into
a disposable Neon database; all shared-column checksums identical; disposable
dropped afterwards.

Phase 1 migration `20261209_phase1_safety` applied to Neon (prod) on
2026-12-09 after a fresh encrypted backup (797 rows,
`deployment/backups/cloudhospital_2026-12-09T21-24-02.json.enc`). Baseline
diff before regenerating showed identical counts on every clinical/financial
table; hash changes were additive columns only (`deleted_at`/`version`/
`is_active`) plus volatile `sessions`/`audit_logs`/`backup_logs` (+1 each from
the verification login/backup) and `users.lastLoginAt`. Post-migration
baseline regenerated (55 tables, 799 rows) and `--verify` green. Print
snapshots 4/4 green. `BACKUP_PASSPHRASE` is set in root `.env` (untracked) —
rotate/store off-box before production.

## 6. Incident response (first 30 minutes)

1. **Patient-safety/data-loss first:** stop the app (`docker compose stop app`)
   to freeze writes if corruption is suspected. Do not delete rows.
2. Take a forensic dump before fixing anything:
   `BACKUP_PASSPHRASE=… npx tsx scripts/backup.ts`.
3. Check `audit_logs` (who/what/when) and app logs around the incident time.
4. Money/stock inconsistency → use built-in corrections only (void/refund,
   stock adjustment). Never edit invoices/payments directly.
5. Restore from backup only after documenting what will be lost (RPO window).
6. User lockout: 5 failed logins lock 15 min (`lockedUntil`); SUPER_ADMIN can
   unlock via Users page. Suspected credential leak → force password reset
   for affected users and revoke sessions (`POST /users/:id/revoke-sessions`).

## 7. Key & secret rotation

| Secret | Where | Rotation |
|---|---|---|
| `SESSION_SECRET` | env | Changing it does not invalidate existing DB sessions (opaque tokens); rotate freely, restart app. |
| DB password | Neon dashboard / VPS `.env.docker` | Rotate provider-side, update env, restart app (pool reconnects). |
| `BACKUP_PASSPHRASE` | offline password manager | Old archives become unrestorable — re-encrypt or keep old passphrase until retention expires. |
| Seed/bootstrap passwords | `SEED_DEV_PASSWORD`, `BOOTSTRAP_ADMIN_*` | Dev-only. Production bootstrap creates the first admin once; remove bootstrap env vars afterwards. Change every seeded account's password on first production login (`mustChangePassword`). |
| TLS certs | `deployment/nginx/certs/` | Certbot: `certbot renew` (document cron), reload nginx. |

## 8. Health checks

- Container: `HEALTHCHECK` hits `GET /api/v1/auth/csrf`.
- Manual: `curl -fsS https://<domain>/api/v1/auth/csrf`.
- DB reachable: app logs on boot (`PrismaService` connect); Neon dashboard
  for pooler saturation.
