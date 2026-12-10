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

- Container: `HEALTHCHECK` hits `GET /api/v1/health/ready` (DB `SELECT 1`,
  5s budget; 503 when unreachable). Render `healthCheckPath` likewise.
- Liveness only (no deps): `GET /api/v1/health/live`.
- Manual: `curl -fsS https://<domain>/api/v1/health/ready`.
- Neon dashboard for pooler saturation.

## 9. Observability (Phase 2)

- **Logs:** pino JSON lines on stdout (`app=cloudhospital-api`). Access log
  per request: `requestId`, method, path (query stripped), status,
  `durationMs`. No bodies/headers are logged; pino redacts credential
  fields. `LOG_LEVEL` env (default `info`).
- **Request IDs:** inbound `x-request-id` honored when well-formed, else
  minted; echoed on every response. Quote it in incident reports.
- **Slow queries:** Prisma `query` events > `SLOW_QUERY_MS` (default 500,
  `0` disables) log `slow query Nms: <SQL with $n placeholders>` — parameter
  values are never logged. Pool tuning: keep the PgBouncer pooler URL for
  the app and add `&connection_limit=10&pool_timeout=20` when saturating
  (verify against Neon limits first).
- **Errors:** unhandled exceptions go to Sentry IF `SENTRY_DSN` is set —
  scrubbed (no request data/headers/cookies, user id only, no
  breadcrumbs/extra). Unset DSN = no-op.
- **Env guardrails:** boot validates env (Zod). Production refuses weak/
  placeholder `SESSION_SECRET` (<32 chars or placeholder-shaped) and any
  `SEED_DEV_PASSWORD`. Dev boots unchanged.
- **OPD auto-close:** transaction-scoped advisory lock
  (`pg_try_advisory_xact_lock`) — at most one instance sweeps; safe behind
  PgBouncer. Behavior unchanged.
- **Phase 2 migration note (2026-12-10):** `20261209_phase2_indexes`
  (7 additive indexes) applied after fresh backup
  (`cloudhospital_2026-12-10T09-49-28.json.enc`, 816 rows). EXPLAIN proof:
  `consultations_encounter_id_idx` already chosen naturally; payments
  index path costed/valid (planner seq-scans the 5-row table today).
  Baseline regenerated — diffs were volatile only (sessions/audit/
  backup_logs/users.lastLoginAt) plus one lab order created by the
  pre-existing `auth-http.e2e` spec run against the dev DB.

## 10. Security & DPDP (Phase 3)

- **Login throttling:** per-IP 15/min on `/auth/login` (10/min on password
  reset + 2FA verify) plus per-account lockout (5 fails → 15 min).
- **Sessions:** opaque hashed tokens; idle timeout `SESSION_IDLE_MINUTES`
  (default 30; 7 days for remember-me), absolute expiry fixed at login
  (`absolute_expires_at`, never extended), token+CSRF rotation every
  `SESSION_ROTATION_AFTER_MINUTES` (default 360) with cookies reissued
  transparently. Password change/reset revokes other sessions.
- **2FA (TOTP):** SUPER_ADMIN/ACCOUNTANT enrol via `POST /auth/2fa/setup`
  → confirm `/auth/2fa/enable` with an authenticator code. Secrets are
  AES-256-GCM encrypted with a SHA-256-derived key from `SESSION_SECRET`
  — **rotating `SESSION_SECRET` therefore invalidates enrolled TOTP
  secrets** (affected users re-enrol; login then asks for setup again).
  Login for enrolled users returns `{requiresTotp, totpChallenge}` (5-min
  HMAC challenge) instead of a session; `POST /auth/2fa/verify` completes.
- **Passwords:** policy on set/change/reset — ≥12 chars, ≥3 character
  classes, local common-password list, no username substring. Seeded
  accounts still on the dev seed password were flagged
  `mustChangePassword` (2026-12-10 sweep: 8 accounts); fresh seeds
  set the flag at creation. Login itself is never policy-blocked.
- **PHI read auditing:** patient view, lab order view/report PDF,
  prescription PDF, and all six IDOR-guarded PDF downloads write audit
  entries (`PHI_*`, `PDF_*_VIEW`) with `breakGlass` metadata.
- **Audit integrity:** append-only at DB level (trigger blocks UPDATE/
  DELETE on `audit_logs` — even the app owner role) + SHA-256 hash chain
  (`prevHash`/`entryHash`, canonical JSON). Verify with
  `cd backend && npx tsx scripts/verify-audit-chain.ts`. Metadata
  redacts secrets AND direct identifiers (name/phone/email/address).
  Export: `GET /api/v1/audit-logs/export.csv` (SUPER_ADMIN only).
  Retention: retained indefinitely in Postgres (append-only); export
  CSV for archival per your DPDP retention schedule.
- **Break-glass:** DOCTOR/HOSPITAL_MANAGER/SUPER_ADMIN may
  `POST /api/v1/audit-logs/break-glass` {entityType, entityId, reason≥10}
  for one record, 15-minute window; use is audited (`BREAK_GLASS_USED`).
  Honored by doctor-scoped reads (patient, lab order/report, prescription
  and the six PDF downloads). Caveat: billing invoice/receipt PDFs also
  require `billing:read`, which the pure DOCTOR role does not hold — the
  permission check runs first, so break-glass applies there only for a
  doctor who also holds that permission.
- **IDOR sweep:** the six PDFs (billing invoice/receipt, pharmacy sale,
  appointment receipt, admission, discharge summary) now enforce the
  same doctor-ownership rule as lab reports/prescriptions; other roles
  unchanged. Linkage verification (invoice↔encounter patient match) is
  SEC-5 — Phase 4 candidate, not silently changed here.
- **Dependency audit (2026-12-10):** frontend 0 vulnerabilities. Backend
  46 (14 high) — all remaining highs need major upgrades (Nest 11→12
  chain incl. body-parser/multer transitives, zod v3→v4) and are
  **accepted risk documented here**, not force-fixed: the app sets an
  explicit valid body limit (`express.json 10mb`), has no upload
  endpoints (multer unused), and CLI/glob advisories are dev-only
  (production image installs `--omit=dev`). Plan the Nest 12 / zod v4
  upgrade as its own maintenance change with full test pass; Dependabot
  (`.github/dependabot.yml`) now proposes weekly minor/patch PRs.
- **Encryption of existing columns:** none changed (propose-only per
  roadmap). New sensitive fields (TOTP secrets today; ABHA/govt IDs in a
  future Phase 7) must be encrypted at rest following the TOTP pattern.
  Patient consent records/export workflows belong to ABHA/ABDM scope
  (Phase 7, propose-only) — not fabricated here.

## 11. Backend quality (Phase 4)

- **Error envelope `code`:** every error response now carries an additive
  machine-readable `code` (e.g. `BAD_REQUEST`, `FORBIDDEN`, `NOT_FOUND`,
  `INTERNAL_ERROR`) alongside the unchanged `statusCode`/`message`/
  `timestamp`/`path` (+ Zod `errors` where present). An explicit `code`
  thrown by a service wins. Legacy clients ignore unknown fields.
- **Pagination metadata:** unchanged by design — the audit list already
  returns `{items,total,totalPages}`; all other lists keep their frozen
  bare-array shapes (enveloping them would break the preservation rule).
- **DB constraints** (`20261210_phase4_constraints`, applied after backup
  `cloudhospital_2026-12-10T12-00-20.json.enc`, 855 rows; data verified
  clean first): `medicine_batches` CHECK `quantity_on_hand >= 0`; partial
  unique indexes = one current bed allocation per bed and per admission;
  triggers make VERIFIED lab results immutable (parameters editable only
  via a new result version; status may only move to `AMENDED`) and
  discharged admissions read-only for charting (vitals/nursing/MAR
  inserts + clinical-notes edits blocked). Expired batches remain a
  service rule (pharmacy FEFO excludes past-expiry batches using the IST
  today) — Postgres CHECKs cannot express time-based rules. Prisma schema
  cannot express these objects, so they live in migration SQL only (drift
  notes in `schema.prisma` comments); do not drop them on `migrate dev`.
- **IST handling centralized** (`hospital-date.ts`): dashboard, reports,
  pharmacy stock/sale, and appointment date filters previously used
  server-local `setHours` day bounds — on a UTC VPS that shifted "today"
  by 5.5h. All now use IST calendar-day helpers (identical results on an
  Asia/Kolkata server). `indianFinancialYearBounds()` (Apr–Mar IST) exists
  as logic + tests only; document numbering formats remain frozen.
- **OpenAPI:** `GET /api/v1/openapi.json` generated from the Zod schemas
  each controller registers (`src/openapi/openapi.registry.ts`, 126 routes
  / 102 paths). Default OFF (`OPENAPI_ENABLED` unset/false → 404); when
  enabled, SUPER_ADMIN session required (others 403, unauthenticated
  401). Keep disabled in production. New endpoints: register the route
  next to its schema in the controller so the doc stays accurate.
- **Shared types via npm workspaces:** deferred — the Docker build context
  and separate frontend/backend installs make a root workspace a
  deploy-pipeline change, not a Phase 4 code change. Revisit if a third
  consumer of the shared schemas appears.
- **Phase 4 migration note (2026-12-10):** backup above (855 rows);
  constraints verified behaviorally in rolled-back transactions
  (negative-stock CHECK, duplicate-current-bed unique violation,
  verified-parameter and discharged-charting trigger raises) — no probe
  data persisted. Baseline regenerated after probes.

## 12. Frontend (Phase 5)

- **Palette (Option A "Clinical Teal", app UI only):** the `medical`
  Tailwind ramp is now teal anchored at `#0F766E` (600) with the full
  50–900 scale defined (200/300/400 were previously dead tokens), and the
  `navy` ramp is the deep-teal sidebar scale (`900 = #0A2E2A`). Class
  names are unchanged, so every existing `bg-medical-*`/`bg-navy-*`
  surface restyles at once. Frozen print sheets use none of these tokens
  (slate + hard-coded hex only) — print snapshots verified 4/4 after the
  change. Inter is now self-hosted (`@fontsource-variable/inter`, bundled
  by Vite): note printed documents now render in Inter instead of the OS
  sans fallback (markup/layout metrics unchanged; snapshots are HTML).
- **Shared UI kit** (`frontend/src/components/ui/`): Radix-based
  `Dialog`/`ConfirmDialog`/`PromptDialog` (Escape + focus handling from
  Radix), `StatusBadge` (+`toneForStatus`), `Toast` (provider mounted in
  AppLayout), `Button`, `Skeleton`/`TableSkeleton`, and a `CommandPalette`
  (Ctrl/Cmd+K quick navigation over the permission-filtered sidebar nav;
  header button on ≥sm screens).
- **Prompt/confirm migration:** all `window.prompt`/`window.confirm`
  sites replaced with kit dialogs, same API payloads — Billing pay /
  refund / void (amount + reason in one dialog; success toasts; invoice
  status via StatusBadge; tabular money), lab order reject (empty submit
  still defaults to "Correction required"; **cancelling now aborts**
  instead of rejecting with the default — deliberate fix, previously a
  prompt-Cancel still rejected), IPD discharge summary, pharmacy return
  reason, staff/user removal confirms, and the AppLayout sign-out modal.
  Staff status pill now reflects the actual status (was always green).
- **Deferred (needs visual verification cycles):** TanStack Query and
  react-hook-form wholesale migration of the hand-rolled page state,
  dark mode, and remaining page-by-page kit adoption (loading skeletons /
  empty states / toasts beyond the migrated flows). Do these with browser
  testing (1366×768 + 390×844) and per-page preservation checks — not
  blind. Initial bundle after Phase 5: 263 kB / 85.9 kB gzip (target
  <250 kB gzip ✓).
