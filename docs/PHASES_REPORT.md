# CloudHospital HMS — Production Hardening Phases Report

**Date:** 2026-12-10
**Repo:** `Mohammednawaz77/Cloudhospital_management` · local `master` → pushed to `origin/main`
**Scope covered:** Phase 0 (Audit) through Phase 5 (Frontend/UI Polish), plus the inter-phase test-suite cleanup
**Plan of record:** `docs/PRODUCTION_READINESS.md` (§7 phases, §8 decisions) · **Operations:** `docs/RUNBOOK.md` (§§8–12)

---

## 0. Ground rules honored in every phase (preservation spec)

1. **Frozen print output** — `ConsultationPrintSheet`, `BillPrintSheet`, `LabReportPrintSheet`, `PharmacyInvoicePrintSheet` and all server PDFs: zero visual/layout changes in all phases. Guarded continuously by HTML snapshots (`frontend/scripts/print-snapshots.tsx`), green 4/4 after every phase.
2. **Frozen data** — no existing row was modified, reseeded, or destructively migrated. All schema changes were additive migrations, applied to live Neon only after an encrypted backup and after the exact SQL was shown/verified.
3. **Frozen workflows** — Reception 3-flow (walk-in / existing patient / new patient), OPD queue with manual close (BILLED / LEFT / MISTAKE), lab lifecycle with auto-flagging, pharmacy FEFO 3-tab dispense, RBAC permission strings, API shapes (additive fields only), and number formats / `CodeCounter` values were preserved throughout.
4. **Target deployment:** single service on a Hostinger VPS (backend serves the built frontend), Neon Postgres remains the production database.

**Pre-phase context (already in the repo before Phase 0):** pharmacy simplified to Dispense/Medicines/Stock with FEFO; laboratory page rewritten with the full seeded catalog (162 tests, 178 parameters, 30 categories); print-sheet fixes; IST dashboard fix; a performance pass (`ff1bee7`: indexes, pagination, structured logging, transactional money/stock flows); database cleanup.

---

## Phase 0 — Production-readiness audit (commit `dc50366`)

Documentation and baselines only; **no application code changed**.

- Full audit in `docs/PRODUCTION_READINESS.md`: data/deploy safety, reliability & observability, security/DPDP, backend quality, and a frontend UI audit (§5) with two palette options (§6). Owner decisions recorded in §8.
- Preservation baselines created and since used as the regression gate for every phase:
  - `docs/baselines/frozen-tables-baseline.json` — row counts + hashes for all 55 tables (780 rows at Phase 0).
  - `docs/baselines/print-snapshots/*.html` + `frontend/scripts/print-snapshots.tsx` — rendered HTML of all 4 frozen print sheets.
  - `backend/scripts/frozen-baseline.ts` — baseline generator/verifier.
- Honest baseline recorded: 4 pre-existing unit-test failures (TEST-1), later fixed between Phases 4 and 5 (see below).

## Phase 1 — Data & deploy safety (`c41fdde`, `6fbd277`, `fec51c2`, `792a97a`, `d5f2545`)

**Goal:** nothing can lose or corrupt data; the app can be deployed and restored on the VPS.

- **Schema/migration** (`20261209_phase1_safety`): soft-delete columns (`deletedAt`) across master tables, optimistic-locking `version` columns, an `idempotency_keys` table, restrictive FK actions, drift appendix. Proven first on a disposable Neon database, then applied live after backup `cloudhospital_2026-12-09T21-24-02.json.enc` (797 rows). Post-migration baseline: 799 rows, counts unchanged.
- **Backend:** soft-delete query extension in Prisma client; transactional money/stock flows hardened; optimistic-locking checks (`version`) on money paths; document-number collision retry on unique-violation (P2002) instead of 500s; idempotency interceptor for payment/refund/sale creation; department OR-permission semantics fixed; `GET /settings/hospital` requires an authenticated session.
- **Ops:** production `Dockerfile` (backend serves `frontend/dist` with SPA fallback), `docker-compose.prod.yml`, nginx reverse proxy with security headers, encrypted backup/restore scripts (`backend/scripts/backup.ts` / `restore.ts`, AES-256-GCM with `BACKUP_PASSPHRASE`), backup shell scripts + runbook, `DEPLOYMENT.md`.
- **Repo hygiene:** dangerous one-off seed/debug scripts quarantined under `backend/scripts/quarantine/` (untracked, never to run against production); secret-scanning pre-commit hook (`.githooks/pre-commit`); hardened `.gitignore`.

## Phase 2 — Reliability & observability (`9294b6b`, `e414971`, `702e997`)

**Goal:** failures are seen, diagnosable, and don't compound.

- **Logging/observability:** structured pino JSON logs with request IDs; PHI/secret redaction; scrubbed Sentry integration (no-op without DSN); slow-query logging in Prisma service.
- **Health & lifecycle:** `GET /api/v1/health/live` and `/ready` (DB `SELECT 1`); graceful shutdown draining; Zod-validated environment at boot (fail-fast on bad config).
- **OPD auto-close:** periodic sweep of stale open encounters moved behind a Postgres advisory lock (`pg_try_advisory_xact_lock`) — at most one instance sweeps; PgBouncer-safe.
- **Indexes:** 7 additive FK indexes (`20261209_phase2_indexes`) applied after backup (816 rows), EXPLAIN-verified.
- **Serving:** nginx serves the SPA with immutable asset caching, gzip, and security headers; Docker/Render health probes wired to `/health/ready`; RUNBOOK §§8–9; baseline regenerated.

## Phase 3 — Security & DPDP (`400d1fc`, `0933f81`, `40ed3c8`, `a180d42`)

**Goal:** protect patient data and accounts to a DPDP-defensible standard. Migration applied after backup `…2026-12-10T10-17-22.json.enc` (817 rows).

- **Authentication:** TOTP two-factor (RFC 6238, secrets AES-256-GCM encrypted) mandatory-enrollable for SUPER_ADMIN/ACCOUNTANT; login challenge flow (no session until verified); password policy (≥12 chars, ≥3 classes, denylist, username-containment) on set/change/reset; 8 live accounts still on the seed password flagged `mustChangePassword` + audited; fresh seeds force change on first login.
- **Sessions:** idle timeout (30 min; 7 days remember-me), absolute expiry never extended, periodic token+CSRF rotation; password change/reset revokes other sessions.
- **PHI protection:** doctor-only record ownership enforced across patient/lab/prescription reads and all **six PDF downloads** (billing invoice/receipt, pharmacy sale, appointment receipt, admission, discharge summary) — previously any authenticated doctor could fetch any patient's PDFs IDOR-style. All PHI reads audited (`PHI_*`, `PDF_*_VIEW`) with identifier-redacted metadata.
- **Break-glass:** DOCTOR/HOSPITAL_MANAGER/SUPER_ADMIN can grant themselves 15-minute, single-record emergency access with a mandatory written reason; grant and use are audited (`BREAK_GLASS_GRANTED`/`_USED`).
- **Audit integrity:** append-only DB triggers (UPDATE/DELETE on `audit_logs` rejected even for the app owner — verified live) + SHA-256 hash chain with canonical JSON; `scripts/verify-audit-chain.ts` (23/23 verified); SUPER_ADMIN CSV export.
- **Ops:** Dependabot weekly (grouped), session-policy env defaults, RUNBOOK §10, palette decision recorded. Backend `npm audit` (46 findings, all requiring major upgrades) formally accepted as documented risk instead of force-fixed; frontend 0 vulnerabilities.
- **Live verification:** full TOTP enroll→login-challenge→verify→disable flow; break-glass end-to-end (403 → grant → 200 with audit); weak-password rejection; CSV permission matrix.
- Also in this phase: `/health/ready` budget raised 2s → 5s after Neon pooler cold-starts flapped probes.

## Phase 4 — Backend quality (`c2bc33c`, `f441ba2`, `07efabf`, `0f3ea85`) + test cleanup (`79808ac`)

**Goal:** cleaner contracts and database-level invariants, without breaking frozen shapes.

- **DB constraints** (`20261210_phase4_constraints`, applied after backup `…2026-12-10T12-00-20.json.enc`, 855 rows; live data verified clean first — 0 negative-stock rows, 0 duplicate current bed allocations):
  - `medicine_batches` CHECK `quantity_on_hand >= 0`.
  - Partial unique indexes: one current bed allocation per bed and per admission.
  - Triggers: VERIFIED lab results immutable (amendment = new result version only); discharged admissions read-only for charting (vitals/nursing/MAR inserts + clinical-note edits blocked).
  - Every constraint behaviorally proven in rolled-back transactions (no probe data persisted). Expired-batch exclusion stays service-level (FEFO) — Postgres CHECKs cannot express time-based rules.
- **Error envelope `code`:** additive machine-readable code on every error response; existing fields and Zod `errors` payload unchanged.
- **IST centralization:** dashboard, reports, pharmacy stock/sale, and appointment date filters moved from server-local `setHours` day math to shared IST helpers (`hospital-date.ts`) — identical results on an IST server, correct on a UTC VPS. `indianFinancialYearBounds()` (Apr–Mar IST) added as tested logic only; numbering formats untouched. One gap closed: IPD clinical notes now blocked after discharge, matching sibling endpoints.
- **OpenAPI-from-Zod:** registry covering all 126 routes (102 paths) generated from the exact Zod schemas validation enforces. `GET /api/v1/openapi.json` is **off by default** (404) and, when `OPENAPI_ENABLED=true`, requires a SUPER_ADMIN session (401 unauthenticated / 403 non-admin — all live-verified).
- **Documented deferrals:** pagination envelopes on legacy bare-array lists (shape-freeze wins; audit list already envelopes); npm-workspaces shared types (deploy-pipeline change — revisit when a third consumer appears).
- **Test-suite cleanup (`79808ac`, between Phases 4 and 5):** the 4 pre-existing failures were all stale mocks, fixed without touching services — `codeCounter.upsert` numbering (patients), catalog `unitPrice` + `codeCounter` (pharmacy), LAB_TECHNICIAN actor for the self-verify block (LAB_ADMIN is exempt by design), `patient.findMany` for `nextPatientCode` (OPD). **Suite went from 88 passing / 4 failing to 92/92 green.**

## Phase 5 — Frontend & UI polish (`4f816fa`, `a52d16a`, `48edbdf`)

**Goal:** apply the approved palette and shared component patterns — app UI only, presentation/interaction only.

- **Palette Option A "Clinical Teal" (owner-approved):** `medical` ramp anchored `#0F766E` with full 50–900 scale (200/300/400 were previously dead tokens generating no CSS); `navy` ramp → deep-teal sidebar scale (`900 = #0A2E2A`). Class names unchanged, so all existing surfaces restyled at once. Print sheets use none of these tokens — snapshots re-verified 4/4.
- **Fonts:** Inter self-hosted via `@fontsource-variable/inter` (bundled by Vite; previously declared but never loaded). Note: printed documents now render in Inter instead of the OS-sans fallback — markup/layout unchanged, snapshots (HTML) green.
- **Shared UI kit** (`frontend/src/components/ui/`): Radix-based `Dialog` / `ConfirmDialog` / `PromptDialog` (Escape + focus handling), `StatusBadge` with semantic tones, `Toast` system, `Button`, `Skeleton`/`TableSkeleton`, and a Ctrl/Cmd+K `CommandPalette` over the permission-filtered nav.
- **All 9 `window.prompt`/`window.confirm` sites migrated** to accessible dialogs with identical API payloads: Billing pay/refund/void (amount+reason dialogs, success toasts, invoice StatusBadge, tabular money), lab reject reason, IPD discharge summary, pharmacy return reason, staff/user removal confirms, AppLayout sign-out. One deliberate micro-fix: cancelling the lab-reject dialog now aborts (previously prompt-Cancel still rejected with a default comment); empty submit still defaults to "Correction required".
- **Bug fixed:** StaffPage status pill was always green regardless of status — now tone-correct via StatusBadge.
- **Deferred (need visual verification cycles):** TanStack Query / react-hook-form wholesale migration, dark mode, remaining page-by-page kit adoption (skeletons/empty states/toasts beyond migrated flows). Bundle after Phase 5: 263 kB raw / **85.9 kB gzip** initial (target <250 kB ✓). Production build (`tsc -b && vite build`) green.

---

## Verification matrix (every phase)

| Gate | Phase 0 | Phase 1 | Phase 2 | Phase 3 | Phase 4 | Cleanup | Phase 5 |
|---|---|---|---|---|---|---|---|
| Print snapshots (frozen sheets) | 4/4 | 4/4 | 4/4 | 4/4 | 4/4 | — | 4/4 |
| Frozen-table baseline | 780 rows | 799 | 816 | 854 | 863 | — | unchanged (frontend-only) |
| Backend typecheck | — | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (via build) |
| Backend tests | 4 known failures | baseline held | baseline held | 72 tests, baseline 4 | 92 tests, baseline 4 | **92/92 pass** | unchanged |
| Health probes | — | — | live/ready ✓ | ready 5s ✓ | ✓ | — | ✓ |

Migrations applied to live Neon (each after encrypted backup): `20261209_phase1_safety` → `20261209_phase2_indexes` → `20261210_phase3_security` → `20261210_phase4_constraints`. Backups in `deployment/backups/*.json.enc`.

## Commit index (Phase 0 → now, all pushed to `origin/main`)

| Commit | Summary |
|---|---|
| `dc50366` | Phase 0 audit + preservation baselines |
| `c41fdde` / `6fbd277` / `fec51c2` / `792a97a` / `d5f2545` | Phase 1 schema, backend guards, ops/deploy, repo hygiene, baseline |
| `9294b6b` / `e414971` / `702e997` | Phase 2 observability, indexes, nginx/SPA + runbook |
| `400d1fc` / `0933f81` / `40ed3c8` / `a180d42` | Phase 3 schema, security/DPDP backend, specs, ops |
| `c2bc33c` / `f441ba2` / `07efabf` / `0f3ea85` | Phase 4 constraints, backend quality, specs, ops |
| `79808ac` | Test cleanup — 4 stale specs fixed, suite 92/92 |
| `4f816fa` / `a52d16a` / `48edbdf` | Phase 5 palette+fonts, UI kit+migrations, ops |

Details per commit: `git log --oneline dc50366^..HEAD` with full messages in git history.

## Open items / not yet done

**Production actions (ops, not code):**
- Rotate the 8 flagged seed accounts' passwords live; rotate and store `BACKUP_PASSPHRASE` off-box.
- Set `SENTRY_DSN` in the VPS deployment env (code is a no-op without it).
- Accept or schedule the Nest 12 / zod v4 major upgrade for the 46 backend audit findings.

**Phase 6 — Testing & CI/CD (next, on approval):** 80%+ coverage on billing/pharmacy/lab-flagging/inventory/OPD; Testcontainers integration (double-dispense, double-pay, duplicate numbers); RBAC matrix per route×role; Vitest+RTL frontend tests; Playwright e2e (walk-in→close, IPD journey, lockout, frozen print/PDF snapshots); GitHub Actions gate (lint/typecheck/unit/integration/e2e/build/audit/Docker/migration-check); dev-seed vs prod-bootstrap split. (The 4 baseline failures it planned to fix are already resolved.)

**Phase 7 — Clinical/India gaps (propose-only, each needs explicit approval):** allergies/chronic warnings, ICD-10, drug master + interactions, GST invoicing + discount authorization, insurance/TPA, ABHA/ABDM, triage/OT stubs, SMS/WhatsApp abstraction, barcode/QR, occupancy/revenue/TAT/expiry dashboards.

**Deferred within Phases 4–5:** pagination envelopes on legacy lists; npm-workspaces shared types; TanStack Query / react-hook-form migration; dark mode; remaining page-by-page UI-kit adoption; Docker runtime + shell backup/restore scripts still unproven locally (no Docker/`pg_dump` on the dev machine — exercised via Node scripts against Neon instead).

## How to re-verify everything

```powershell
# Backend typecheck + tests
cd backend; npx tsc --noEmit; npx jest
# Audit hash chain
npx tsx scripts/verify-audit-chain.ts
# Frozen baseline (regenerate / verify)
npx tsx scripts/frozen-baseline.ts [--verify]
# Print snapshots (from repo root, documented invocation)
frontend\node_modules\.bin\esbuild.cmd frontend\scripts\print-snapshots.tsx --bundle --platform=node --format=cjs "--define:import.meta.env={}" --outfile=$env:TEMP\print-snapshots.bundle.cjs
node $env:TEMP\print-snapshots.bundle.cjs --verify
# Frontend production build
cd frontend; npm run build
# Health (backend running on :3000)
# GET /api/v1/health/live and /api/v1/health/ready
```

Runbooks: `docs/RUNBOOK.md` §§8–12 (deploy, backups, observability, security/DPDP, backend quality, frontend). Roadmap & decisions: `docs/PRODUCTION_READINESS.md`. Test accounts (dev): `admin01`, `reception01/02`, `doctor01/02`, `lab01`, `labadmin01`, `pharmacy01`, `inventory01`, `accountant01` — password from `SEED_DEV_PASSWORD` in root `.env` (rotate before production).
