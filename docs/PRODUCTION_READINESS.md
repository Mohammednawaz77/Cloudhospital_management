# CloudHospital — Production Readiness Audit (Phase 0)

**Date:** 2026-12-09 · **Commit audited:** `f2b0c43` · **Branch:** master (pushed to main)
**Scope:** Read-only audit of actual code (not just `ARCHITECTURE.txt`). No application code was modified in Phase 0. The only additions are the preservation baselines described in §2.
**Recommendation:** Do not go live with real patient/financial data until the Critical items in §3.1 are resolved. Everything else is a sequenced roadmap (§7), not a rewrite.

---

## 1. Executive summary

CloudHospital is a well-structured modular monolith (NestJS + Prisma + PostgreSQL backend, React + Vite + Tailwind frontend) with genuinely good bones: consistent layered modules, Zod validation on every mutation, transactional money/stock writes in most places, hashed opaque sessions with CSRF protection, and granular RBAC permissions enforced on both API and UI.

The production risks are concentrated in **data safety and operations**, not architecture:

| # | Headline risk | Severity |
|---|---|---|
| 1 | **No automated backups exist.** `BackupLog` model is never written; only a manual `pg_dump` script with no retention, no restore test, no off-site copy. Neon PITR is documented as not configured. | **Critical** |
| 2 | **Production boots with `prisma db push`** (root Dockerfile CMD), and the migration history has **drifted from the schema** on runtime-used fields (`code_counters` table and Medicine pack fields are in no migration). A fresh `migrate deploy` would produce a broken database. | **Critical** |
| 3 | **One fully public endpoint**: `GET /settings/hospital` has no guards at all. | **Critical** |
| 4 | Two untracked copies of `seed-lab-tests.ts` can zero live lab-test prices and `deleteMany` all reference parameters if run against the real DB; one copy is broken mid-run. | **High** |
| 5 | The hardcoded dev seed password is printed in `ARCHITECTURE.txt` (tracked). | **High** |
| 6 | 4 of 29 existing backend tests fail at baseline (mock drift). No CI, no Playwright/Vitest, no real-DB integration tests. | **High** |
| 7 | Number generation for invoices/tokens uses random values (`generateCode`) instead of the atomic `CodeCounter` path already in the codebase; patient-code generation has a read-then-write race. | **High** |
| 8 | Cascade deletes on clinical/financial children are latent (safe only because no code path hard-deletes today). | **High** (latent) |

Frontend UI is functional and consistent enough for trained staff, but has no shared component system, essentially no accessibility associations for form labels, no global toasts, money entry via `window.prompt` in Billing, and no unsaved-changes protection on long clinical forms. Full UI audit in §5; two palette options in §6 for your choice before Phase 5.

**Verified good (keep):** Zod validation on 100% of mutation endpoints; `$transaction` on pharmacy sale/return, inventory receive/adjust, IPD admit/transfer/discharge, OPD reception-visit/consultation, lab lifecycle steps, payments & refunds; argon2id + lockout (5 fails / 15 min); SHA-256-hashed session tokens; audit metadata sanitizer; route-level `React.lazy` code-splitting for all 22 secured pages; `.env` is **not** git-tracked (verified: only `.env.example` is tracked).

---

## 2. Preservation baselines added in Phase 0 (Section 1 compliance)

Per your preservation rules, characterization baselines now exist **before any refactor**. They are additive test tooling only; no application code was touched.

### 2.1 Frozen-table counts & checksums — `docs/baselines/frozen-tables-baseline.json`
- Generator: `backend/scripts/frozen-baseline.ts` (**read-only SELECTs**, prints no row data).
- Covers all **54 tables**. Baseline at 2026-12-09: **780 total rows**.
- Key frozen counts: users 14 · roles 10 · doctors 4 · patients 4 · appointments 4 · encounters 4 · invoices 5 · payments 4 · lab_categories 30 · lab_tests 162 · lab_test_parameters 178 · medicines 1 · medicine_batches 1 · wards 0 · beds 0 · admissions 0 · pharmacy_sales 1 · audit_logs 120 · code_counters 3 · hospital_settings 1.
- Verify anytime (must pass before/after every phase):
  `cd backend && npx tsx scripts/frozen-baseline.ts --verify`
- Note: `sessions` and `audit_logs` legitimately grow during normal use — expect those two to differ; all clinical/financial/master tables must match exactly. Re-baselining requires your explicit approval.

### 2.2 Print-sheet snapshots — `docs/baselines/print-snapshots/*.html`
- Generator: `frontend/scripts/print-snapshots.tsx` renders all four frozen components (`ConsultationPrintSheet`, `BillPrintSheet`, `LabReportPrintSheet`, `PharmacyInvoicePrintSheet`) with fixed fixtures (TZ pinned to Asia/Kolkata) to static HTML goldens: consultation 4,046 B · bill 4,371 B · lab report 2,992 B · pharmacy invoice 2,868 B.
- Verify: bundle with esbuild (`--format=cjs --define:import.meta.env={}` — command in the script header) then `node print-snapshots.bundle.cjs --verify` → exit 1 on any markup diff.
- **Known coupling (important):** the print sheets use **zero inline styles** — they are pure Tailwind classes + arbitrary values, styled by global CSS (`frontend/src/index.css` `@page`/`@media print`/`.a4-print-sheet`, Tailwind preflight, body font). Any global CSS/Tailwind/palette change *will* restyle printed output. Phase 5 tokens must therefore exclude print output (print palette stays hard-coded `#1e3a5f`/`#24527f`/slate), and these snapshots must stay green through every phase.
- **Server PDFs:** byte-identical snapshots are brittle (embedded timestamps/IDs). Plan (Phase 1 gate, before any PDF-touching change): generate PDFs from a disposable DB fixture and snapshot **extracted text + page count** instead of bytes. No PDF code will be touched before that gate exists.

### 2.3 Baseline verification results (2026-12-09)
| Check | Result |
|---|---|
| Frozen-table baseline `--verify` | ✅ PASS (54/54 tables) |
| Print snapshots `--verify` | ✅ PASS (4/4 documents) |
| Backend `tsc --noEmit` | ✅ PASS |
| Frontend `npm run build` | ✅ PASS (tsc + vite; LaboratoryPage 62.2 kB / 11.4 kB gzip) |
| Backend Jest suite | ⚠️ **25 passed, 4 failed (pre-existing)** — see §4.6. No code was changed in Phase 0, so these failures are the baseline. |

---

## 3. Findings by area

### 3.1 Security

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| SEC-1 | **Critical** | `GET /settings/hospital` has **no guards** — unauthenticated anyone can read hospital profile (name, address, phone, email). PATCH is correctly guarded, which makes it look intentional-but-wrong. | `settings.controller.ts:37-40` (no `@UseGuards` at class or method level) |
| SEC-2 | High | `GET /staff/departments` (`StaffController`) is authentication-only: no `@RequirePermissions`. Authenticated routes `logout`/`change-password`/`me` are also permission-less (acceptable by design, but `me`/`change-password` should stay that way consciously). PermissionsGuard **allows access when no permissions are listed** (`permissions.guard.ts:21-23`), and guards are opt-in per controller — there is no global SessionAuthGuard safety net, so forgetting a decorator = public. | `staff.controller.ts:59-62`; `auth.controller.ts:50,120,135,168`; `app.module.ts:54-62` |
| SEC-3 | High | Dev seed password printed in tracked `ARCHITECTURE.txt`. Anyone with repo access knows the seed credential for every seeded account. | `ARCHITECTURE.txt` §5A |
| SEC-4 | High | **IDOR on PDF downloads:** 5 endpoints serve sensitive PDFs with only a role permission, no record-level ownership check: billing invoice PDF, pharmacy sale invoice PDF, appointment receipt PDF, IPD admission PDF, discharge-summary PDF. (Lab report PDF and prescription PDF *do* check doctor ownership — copy that pattern.) | `billing.controller.ts:136`, `pharmacy.controller.ts:135`, `appointments.controller.ts:76`, `ipd.controller.ts:188,197` |
| SEC-5 | Medium | `BillingService.createInvoice` accepts `patientId` + optional `encounterId` with **no verification they belong together** (existence only). Wrong linkage corrupts per-encounter billing history. | `billing.controller.ts:70-78` |
| SEC-6 | Medium | `SESSION_SECRET` is documented everywhere but **never read in `backend/src`** — dead config. Rotation procedures based on it would be theatre. Sessions are opaque hashed tokens (fine), document reality. | grep `backend/src` = 0 hits |
| SEC-7 | Medium | Compose fallback DB password `cloudhospital_dev_password_change_me` if env unset (`deployment/docker-compose.yml:8,33`). | — |
| SEC-8 | Medium | Session policy gaps vs Phase 3 spec: no idle timeout, no session rotation on login/privilege change, no TOTP 2FA for SUPER_ADMIN/ACCOUNTANT, no breached-password check, no per-IP login throttle (global 200/min/IP exists via ThrottlerGuard). | `auth.service.ts` |
| SEC-9 | Medium | Audit logs contain PHI identifiers (patient code/name/phone in metadata). Sanitizer redacts secrets but not PHI. For DPDP, audit minimization/retention policy needed. | `opd.service.ts:344`, `audit.service.ts:14-25` |
| SEC-10 | Low | Error filter passes `exception.getResponse()` through unsanitized; envelope shape is otherwise consistent and frozen-compatible (additive `code` field proposed in Phase 4). | `http-exception.filter.ts:30-35` |
| ✅ | — | **Good:** argon2id, 5-fail/15-min lockout, hashed session tokens, double-submit CSRF (global guard), helmet, credentialed CORS allow-list, Zod on all mutations, audit-IP capture. | — |

### 3.2 Data integrity & concurrency

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| DATA-1 | **Critical** | **Migration drift.** `code_counters` table and Medicine pack fields (`baseUnit`, `packName`, `packSize`, `unitPrice`, `packPrice`) exist in `schema.prisma` and are used at runtime but in **no migration**. Fresh `migrate deploy` → pharmacy queries and `nextCode` numbering fail. Drift is currently masked because production boots with `prisma db push`. Also `LabOrder @@index([status, orderedAt])` absent from migrations; minor `logoUrl` type mismatch. | `schema.prisma:691-695,1029-1034`; `database/migrations/*` (3 migrations: init, phase2_auth, phase3_core) |
| DATA-2 | High | **Non-transactional money/stock writes:** `BillingService.createInvoice`, `createInvoiceFromLabOrder`, `createExpense` (single nested create today — low risk *currently*, but no tx guard if extended), and `PharmacyService.createMedicine` (medicine + batch + stock movement as 3 sequential awaits — partial failure leaves stock without medicine or vice versa). Everything else major is transactional. | `billing.service.ts:72-97,118-143,285-296`; `pharmacy.service.ts:112-157` |
| DATA-3 | High | **Numbering races:** `generateCode()` (date + `Math.random()`) is used for invoice numbers, receipt numbers, encounter/appointment codes, PO/al sale/admission numbers. Two requests in the same millisecond can collide; DB `@unique` then throws a 500 to staff mid-billing. The atomic `nextCode()` (CodeCounter upsert-increment) exists and is used in some paths — unify on it **without changing number formats or resetting counters** (frozen). `nextPatientCode()` read-then-writes (find → create) — same race. **Never reset CodeCounter values.** | `code-generator.ts:2-18`; `patient-code.ts:2-20` |
| DATA-4 | High (latent) | **Cascade deletes:** 16 explicit `onDelete: Cascade`. Dangerous chains if a parent is ever hard-deleted: Admission → vitals/nursing-notes/MAR (`schema.prisma:464,478,494`); LabOrder → items (`:602`); Invoice → items (`:935`); PharmacySale → items (`:861`); Prescription → items (`:381`); LabResult → parameters (`:657`). **Mitigating fact:** zero `delete/deleteMany` calls exist in `backend/src` today — deletes are soft updates. Risk is latent (future admin script / Prisma Studio / seed). Phase 1: Restrict + soft-delete. | §3.2 evidence in schema |
| DATA-5 | High | **No soft-delete on core records.** `deletedAt` exists only on User, Department, Staff, Patient, Medicine, Supplier. Encounter, Consultation, Prescription, Admission, LabOrder/Result, Invoice, Payment, PharmacySale have none. | `schema.prisma` (6 of 54 models) |
| DATA-6 | Medium | **Bed double-allocation:** no DB constraint prevents two current allocations for one bed; safety relies entirely on the admit transaction's status check. Add partial unique index (Phase 1, additive). `Bed @@unique([wardId, bedNumber])` and `MedicineBatch @@unique([medicineId, batchNumber])` already correct. | `schema.prisma:500-515` |
| DATA-7 | Medium | **No optimistic locking** anywhere (`LabResult.version` is content versioning, never checked in a `where`). Concurrent edits to Encounter/Invoice/LabOrder/Admission/MedicineBatch are last-write-wins. Phase 1 adds `version` columns (additive, default 1) + 409s. | — |
| DATA-8 | Medium | **No DB guard against negative stock / expired dispensing** — enforced in service code only (which is transactional and tested). Add CHECK constraints in Phase 4. | — |
| DATA-9 | Medium | Unindexed FKs on child tables: PrescriptionItem, InvoiceItem, LabTestParameter, LabResultParameter, LabVerification, PurchaseItem, PharmacySaleItem, SalesReturn, StockAdjustment, Refund, Expense, LabCategory. Postgres does not auto-index FKs → seq scans on joins/cascades as data grows. Additive indexes in Phase 2. | `schema.prisma` per-model `@@index` |
| DATA-10 | Medium | `LabCategory.isActive` referenced by UI, absent from schema **and** DB (known, previously flagged). Category cannot be retired without breaking LabTest FK. Additive migration in Phase 1 (shown to you first, per rules). | `schema.prisma:521-531`; `DEPLOYMENT.md:145-147` |
| DATA-11 | Low | Verified lab results are content-versioned (new result row increments version) — good; but nothing prevents *editing* a verified result in place via result-entry paths beyond service checks. Phase 4: amendment-only rule. | `laboratory.service.ts:552,733` |

### 3.3 Performance & scalability (@ 50–100 patients/day this is mostly "watch", not urgent)

| ID | Severity | Finding |
|---|---|---|
| PERF-1 | High | **Pagination inconsistent:** only 4 of ~20 list endpoints accept pagination params with caps (patients limit≤100, lab orders, lab worklist, audit-logs). 17 endpoints have hardcoded `take` (50/100/150 — inconsistent) or **none** (`GET /users`, `/staff`, `/pharmacy/medicines`, `/pharmacy/stock`, `/inventory/batches`, `/reports/:type`, `/opd/queue`). At current data sizes harmless; at 500+ medicines/patients becomes slow and heavy. Phase 4 adds metadata **additively** without breaking response shapes. |
| PERF-2 | Medium | No slow-query logging, no pool tuning documented for the Neon PgBouncer connection; Prisma connection limit unspecified. Phase 2. |
| PERF-3 | Low | Frontend already route-splits (22 lazy pages). Initial bundle `index` 213 kB (69.6 kB gzip). Laboratory chunk is largest (62 kB). Dead deps `clsx`/`tailwind-merge` declared, unused. Phase 5 targets <250 kB gzip initial (already compliant). |

### 3.4 Date/time handling (IST/India)

| ID | Severity | Finding |
|---|---|---|
| DATE-1 | Medium | `hospital-date.ts` (shift +5.5h → UTC date → shift back) is **correct** but used in only 2 places (OPD queue/auto-close, lab finance today). Dashboard KPIs, appointment list-by-date/availability, reports ranges, pharmacy expiry filtering, and lab month-start use **server-local `setHours(0,0,0,0)`** — no `TZ` is set in any Dockerfile/compose/Render config, so on UTC servers "today" is wrong between 00:00–05:29 IST. Pharmacy expiry (`@db.Date`) can misclassify batches expiring "today". Centralize in Phase 4, keep stored UTC. |
| DATE-2 | Medium | **No financial-year (Apr–Mar) handling anywhere** — summaries are calendar-month. Required before any GST/statutory reporting (Phase 7 proposal only). |
| ✅ | — | All instant timestamps (lockout, check-in, submittedAt…) are TZ-safe. |

### 3.5 Ops / deployment

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| OPS-1 | **Critical** | **No automated backups.** Manual `deployment/backups/backup.sh` (`pg_dump \| gzip`) only: no schedule/cron/sidecar, no retention, no encryption, no integrity check, no off-site copy, no failure alerting, no `BackupLog` write (model exists, never used). `restore.sh` pipes straight into `psql` — overwrites live DB with no confirmation or pre-restore snapshot. | `deployment/backups/*`; `schema.prisma:1017-1027` |
| OPS-2 | **Critical** | Root Dockerfile: single-stage `node:20-bookworm` (floating tag), `COPY . .`, **devDeps + seeds + docs baked into image**, runs as **root**, **no HEALTHCHECK**, CMD = `prisma db push && node …` on every boot (see DATA-1). `deployment/Dockerfile.backend` is multi-stage but copies full `node_modules` incl. devDeps and applies **no migrations**; Node versions diverge (20 vs 22). Three deployment topologies coexist (Render single-service, compose 4-service, Vercel serverless `backend/api/index.ts`). | `Dockerfile:1-13`; `deployment/Dockerfile.*`; `render.yaml` |
| OPS-3 | Medium | Compose: plain HTTP nginx on 8080 all interfaces, no TLS/HSTS/CSP in repo nginx config (TLS presumably terminated at Render/host — unverifiable from repo), no resource limits. Postgres healthcheck + `depends_on: service_healthy` + named volume are correct. | `deployment/docker-compose.yml`; `deployment/nginx/nginx.conf` |
| OPS-4 | Medium | `.dockerignore` gaps: a local backup dump (`deployment/backups/*.sql.gz`, only git-ignored) would bake into the Render image via `COPY . .`. `.gitignore` misses `.env.production`/`.staging`/`*.pem`. | `.dockerignore:1-7`; `.gitignore:12-16,31-33` |
| OPS-5 | Medium | No `/health` endpoints; Render has no `healthCheckPath`; graceful shutdown not configured (in-flight requests dropped on redeploy). Phase 2 (Terminus). | — |
| OPS-6 | Low | OPD auto-close runs on an in-process interval — correct today, but must become the advisory-locked scheduled job in Phase 2 before any scaling-out. Behavior identical. | `opd.service.ts` |
| ✅ | — | **Good:** `restart: unless-stopped` in compose, loopback-bound Postgres port, `SESSION_SECRET generateValue` on Render, named PG volume. | — |

### 3.6 Testing & CI/CD

| ID | Severity | Finding |
|---|---|---|
| TEST-1 | High | **4 pre-existing failures at baseline** (25/29 pass): `patients.service.spec` (duplicate-detection — mock now lacks `codeCounter.upsert`), `pharmacy.service.spec` (FEFO dispense), `laboratory.service.spec` (self-verify 403), `opd.service.spec` (atomic reception visit). All are mock/behavior drift — the services evolved, specs didn't. Phase 6 fixes and locks them. |
| TEST-2 | High | **No CI at all** — no `.github/workflows`. Nothing gates PRs to `main` (which auto-deploys). |
| TEST-3 | Medium | No real-DB integration tests (all mocked Prisma) — transaction/concurrency behavior is assumed, not proven. No Playwright, no Vitest/RTL. Inventory/staff/settings/reports/audit services have **zero specs**. |
| ✅ | — | 9 spec files exist and cover the highest-risk services (billing, pharmacy FEFO, lab verify rules, IPD bed 409, auth lockout/CSRF/RBAC matrix_partial). Jest config is sane. |

### 3.7 Untracked scripts in repo root of backend/ (verified read-only analysis)

| File | What it does | Verdict |
|---|---|---|
| `backend/check-counts.ts` | Counts/finds lab categories/tests/parameters, logs | **Read-only. Safe.** Relocate to `backend/scripts/` or delete in Phase 1 git hygiene. |
| `backend/check-gender.ts` | Lists gender-specific lab parameters | **Read-only. Safe.** Same. |
| `backend/verify-params.ts` | Prints parameters for HB/HDL/CREAT/HIV/CHOL/TG/eGFR | **Read-only. Safe.** Same. |
| `backend/seed-lab-tests.ts` | **Upserts tests with `price: 0`, `deleteMany` + recreates ALL parameters** | **DANGEROUS if run on real DB** — zeroes admin-entered prices, destroys ranges. Must be quarantined (Phase 1). |
| `database/seed-lab-tests.ts` | Near-duplicate, plus `debug-output.txt` appends | **DANGEROUS and broken** — references undeclared `hasGenderSpecific`/`rangeStr`; crashes *after* `deleteMany` + price writes → partial destruction. Quarantine in Phase 1. |

These five files are **untracked** (not in git) — they exist only on this machine. Phase 1 git hygiene must ensure they never get committed or run against production.

### 3.8 Frontend quality (summary — full audit §5)

High: placeholder-only labels on 13/24 pages (screen readers get nothing); zero modal Escape/focus-trap/keyboard shortcuts anywhere; money amounts entered via `window.prompt` in Billing; no unsaved-changes protection on clinical forms; Staff status pill always green regardless of value (`StaffPage.tsx:163`, misleading). Medium: ≥9 primary-button styles, 6 hand-rolled modals with 3 overlay colours, ≥8 ad-hoc badge colour systems, text-only/no loading states on most pages, no global toast, `focus-visible` absent, slate-400 small text fails WCAG AA (~2.9:1, 59 hits).

---

## 4. (Reserved — see §3.6 for test baseline details)

*(Numbering kept stable for cross-referencing in later phase reports.)*

---

## 5. UI audit (current screens)

### 5.1 Design tokens today (exact values)
- **Brand:** navy `#0B1F3A / #102A4C / #173A67` (sidebar), medical blue `#EFF6FF / #DBEAFE / #1D6FE8 / #1558C0 / #114496` (`tailwind.config.js:6-19`). Everything else is stock Tailwind slate/red/emerald/amber/sky.
- **Surfaces:** page `bg-slate-50`, cards white + `shadow-sm`, radius `rounded-xl` cards / `rounded-lg` controls (convention only, no tokens).
- **Fonts:** stack declares Inter first (`index.css:7`) but **Inter is never loaded** (no `<link>`, no `@font-face`, no font files) — users see their OS sans. Self-hosted Inter is in the Phase 5 plan.
- **Dark mode:** none (zero `dark:` classes). **CSS variables:** none. **Dead tokens:** `medical-200/300/400` used in 6 places but undefined → classes silently generate nothing.
- **Print palette is separate and frozen:** sheets hard-code `#1e3a5f`, `#24527f`, slate-900 — Phase 5 tokens must not touch them (see §2.2 coupling warning).

### 5.2 Inconsistencies & missing states (counts are grep-verified)
- **No shared UI components** — `src/components/` has only Autocomplete, ErrorBoundary + 4 print sheets. No Button/Input/Modal/Table/Badge component exists; every page hand-rolls patterns. Root cause of most findings below.
- **Buttons:** `bg-medical-600` on 61 lines but only 10 have `hover:`; ≥9 distinct primary styles (incl. a navy CTA competing with the blue one on the *same page*, Reception). Semantic primaries (emerald/sky/amber/red) used ad-hoc per section.
- **Modals:** 6 hand-rolled `fixed inset-0` overlays, 3 different backdrop colours (`bg-black/30`, `/50`, `bg-slate-900/50`); inconsistently closable; no Escape, no focus trap, no `role="dialog"` (0 hits app-wide).
- **Selects/search:** 45 native `<select>`s; Autocomplete used in only 3 places; patient picking elsewhere is raw select/search input. Reception queue dropdown is defective (trigger `onClick={() => {}}`, menu always rendered, no outside-click close).
- **Tables:** header pattern consistent (`bg-slate-50 … uppercase text-slate-500`), but **no sticky headers, no striping, row hover on only 4 pages**, `scope` on `<th>` = 0, no `<caption>`.
- **Status badges:** ≥8 ad-hoc systems for the same job (incl. one duplicated verbatim in two pages). Lab "verified" appears sky in entry section and amber in verify section.
- **Loading:** skeleton on Dashboard only; plain "Loading…" text on 7 pages; **blank flash** on the main lists of ~12 pages. Save-in-progress states sporadic (19 "Saving…" text swaps, many submits unguarded against double-click).
- **Empty states:** single slate-400 line on ~11 pages; blank tables (header over empty body) on Accounts/Billing/Staff/Suppliers/Inventory/Appointments/IPD/OPD.
- **Feedback:** no global toast (only Reception queue-close has a local one). Everywhere else: persistent inline error/success banners, no retry action. Destructive/money flows use `window.prompt/confirm` (Billing payment/refund/void amounts — **highest UX risk**), discharge, pharmacy return, lab reject, user/staff delete confirms.
- **Forms:** no react-hook-form; hand-controlled `useState` everywhere (LaboratoryPage ~30 hooks). Validation = native `required` (109 hits) + ad-hoc checks; errors only as top banner. **No unsaved-changes guard, no draft autosave, no localStorage use at all** — accidental navigation loses long clinical forms. Keyboard: **zero shortcuts** in the app (`Escape|keydown` = 0). `aria-label` = 2 hits total (sidebar toggles). `focus-visible` = 0. `text-slate-400` small text (59 hits) ≈2.9:1 — fails WCAG AA in exactly the loading/empty/timestamp text staff must read.
- **Oversized pages:** LaboratoryPage 1,447 lines (incl. two near-duplicate ~110-line edit-test modals), PharmacyPage 809, ReceptionPage 726, ReceptionBillingPage 616, AppointmentsPage 520, IpdPage 508. Ward/bed setup is implemented **twice** (`WardSetupPage` standalone + inside `IpdPage`).
- **Strengths to preserve:** route-level `React.lazy` on all 22 secured pages (already code-split); Login page's properly associated labels + focus rings (copy this pattern); Dashboard skeleton; consistent `overflow-x-auto` table wrappers; frozen print sheets isolated behind `print:hidden` hosts.

### 5.3 What Phase 5 will fix (presentation/interaction only, per your rules)
Shared `components/ui/` kit (Button/Input/Select/Combobox/Switch/Badge/Table/Tabs/Dialog/Toast/Skeleton/Pagination…), Radix primitives, TanStack Query, react-hook-form + shared Zod, StatusBadge semantic system, loading skeletons + empty states + toasts + ConfirmDialog for money/destructive actions, Cmd/Ctrl+K palette, OPD/lab list polish, dark mode for app UI only, WCAG 2.1 AA pass, tabular numbers. Page-by-page migration in your specified order, screenshots + preservation report per page.

---

## 6. Palette options for Phase 5 (app UI only — print sheets stay hard-coded `#1e3a5f`/`#24527f`/light forever)

Both options use HSL CSS-variable tokens, light + dark variants, WCAG AA-checked text pairs, and keep the current semantic colours (status hues) familiar to staff. **Please pick A, B, or "keep current navy/medical blue" before Phase 5 starts** (nothing in Phases 1–4 depends on this choice).

### Option A — "Clinical Teal" (calm, medical, closest to today's blue)
| Token | Light | Dark |
|---|---|---|
| background | `#F6FAF9` | `#0B1717` |
| surface/card | `#FFFFFF` | `#122222` |
| text primary | `#0F2B29` | `#E6F2F0` |
| text muted | `#52726E` (≥4.6:1 on white) | `#9DB8B3` |
| primary | teal `#0F766E` (5.5:1 vs white ✓) | `#2DD4BF` accents on dark, buttons `#14B8A6` |
| sidebar | `#0A2E2A` deep teal (near today's navy) | `#081F1D` |
| accent/highlight | `#0EA5E9` sky (sparingly) | `#38BDF8` |
| success / warning / danger | `#15803D` / `#B45309` / `#B91C1C` | brightened equivalents |

Keeps the current "deep sidebar + blue-green primary" feel; lowest retraining cost; teal reads "clinical/clean" and prints-friendly greys stay neutral.

### Option B — "Midnight Indigo" (modern SaaS, highest contrast)
| Token | Light | Dark |
|---|---|---|
| background | `#F8F9FC` | `#0E0F1A` |
| surface/card | `#FFFFFF` | `#171927` |
| text primary | `#171A2E` | `#ECECF5` |
| text muted | `#5A5F7A` (≥4.8:1 on white) | `#A3A8C4` |
| primary | indigo `#4F46E5` (6.3:1 vs white ✓) | `#818CF8` |
| sidebar | `#191A33` midnight indigo | `#121324` |
| accent/highlight | amber `#D97706` (warnings/attention only) | `#FBBF24` |
| success / warning / danger | `#15803D` / `#B45309` / `#DC2626` | brightened equivalents |

Sharper, more "product" feel; indigo+amber gives strong primary/attention separation for billing/queue alerts. Slightly bigger visual change from today.

Either option: money/vitals use tabular-nums; status colours mapped once in `StatusBadge` (scheduled/grey-blue, waiting/amber, in-progress/sky, completed/emerald, cancelled/red, paid/emerald, partial/amber, unpaid/red, High/red+↑, Low/amber+↓, Normal/slate) and reused everywhere §5.2 found drift.

---

## 7. Prioritized roadmap (maps to your phases; nothing starts without your approval)

**Gate before ANY refactor:** §2 baselines stay green (already in place). Server-PDF text snapshots added at Phase 1 start, before any PdfService-adjacent change.

### Phase 1 — Data & deploy safety (Critical path)
1. Fix migration drift **additively, shown to you first**: new migration creating `code_counters` + Medicine pack columns (+ backfill), `LabCategory.isActive`, partial-unique for current bed allocations. Prove fresh-DB `migrate deploy` reproduces schema; verify on disposable DB; backup + restore drill **before** applying to Neon.
2. Dockerfile: `prisma db push` → separate `migrate deploy` step; multi-stage, pinned base, non-root, healthcheck, no devDeps/seeds. Production compose (app + postgres-or-Neon + nginx + backup) with volumes/restart policies.
3. Nightly encrypted compressed `pg_dump`, 30-day retention, restore script + tested drill, `BackupLog` writes, stated RPO ≤24h / RTO ≤4h (confirm targets).
4. Cascade→Restrict on clinical/financial relations; soft-delete (`deletedAt`, backfilled null) + Prisma extension hiding deleted rows for Patient/Encounter/Invoice/Prescription/LabOrder/Admission. **All existing rows remain visible/unchanged.**
5. Invoice/payment immutability (void/refund only — already the flow); idempotency keys on payment/refund/sale/invoice creation; optimistic `version` columns (+409) on Encounter/Invoice/LabOrder/Admission/MedicineBatch; concurrency-test numbering (unify on `nextCode` **without format/sequence changes**).
6. Git hygiene: quarantine the two `seed-lab-tests.ts` copies (read-only check scripts may relocate to `backend/scripts/`), tighten `.gitignore`, secret-scanning pre-commit, **remove dev password from `ARCHITECTURE.txt`** (SEC-3), guard `GET /settings/hospital` (SEC-1), add `@RequirePermissions` to departments route (SEC-2), wrap DATA-2 writes in transactions.

### Phase 2 — Reliability & observability
Advisory-locked idempotent auto-close job (behavior identical) · pino JSON logging + request IDs + PHI redaction · Sentry (scrubbed) · `/health/live|ready` · graceful shutdown · Zod env validation refusing weak prod secrets · SPA served by Nginx (gzip/brotli, immutable caching, CSP/headers; Express static = dev fallback) · pool tuning + slow-query log · indexes for §3.2 DATA-9 with EXPLAIN ANALYZE proof.

### Phase 3 — Security & compliance (DPDP)
Login throttling per-account + per-IP · session idle/absolute timeout + rotation · TOTP 2FA for SUPER_ADMIN/ACCOUNTANT · password policy + breached check · forced seed-credential rotation · **PHI read auditing** + append-only audit (revoke UPDATE/DELETE, optional hash chain) + SUPER_ADMIN CSV export · break-glass with mandatory reason · encrypt *new* sensitive fields (ABHA/govt ID), propose-only for existing · consent/export/retention config · IDOR sweep (SEC-4/5 pattern) · OWASP checklist + `npm audit` gate + Dependabot.

### Phase 4 — Backend quality
OpenAPI from Zod (off/protected in prod) · shared Zod/types via workspaces · additive `code` in error envelope + additive pagination metadata · DB constraints (stock ≥0, expired-not-dispensable, verified-result amendment-only, discharged read-only, bed double-alloc constraint) · centralized IST handling + midnight/FY-boundary tests (FY *logic* only when you approve GST scope).

### Phase 5 — Frontend architecture & UI polish
Your full spec (shadcn/Radix kit, TanStack Query, react-hook-form, tokens + dark mode app-only, StatusBadge, buttons/toggles/smoothness/form rules, Cmd+K, OPD/lab polish, a11y AA, Lighthouse gates, i18n scaffolding app-only). Migration order as specified, one page at a time with before/after screenshots + preservation report. **Blocked on your palette choice (§6).**

### Phase 6 — Testing & CI/CD
Fix the 4 baseline failures (TEST-1) · 80%+ coverage on billing/pharmacy/lab-flagging/inventory/OPD · Testcontainers integration (double-dispense, double-pay, duplicate numbers) · RBAC matrix per route×role · Vitest+RTL frontend · Playwright e2e (walk-in→close, IPD journey, lockout, permission-denied, frozen print/PDF snapshots) · GitHub Actions gate (lint/typecheck/unit/integration/e2e/build/audit/Docker/migration-check) · dev-seed vs prod-bootstrap split.

### Phase 7 — Clinical/India gaps (propose-only, each needs explicit approval)
Allergies/chronic warnings · ICD-10 · drug master + interactions · GST invoicing + discount authorization · insurance/TPA · ABHA/ABDM · triage/OT stubs · SMS/WhatsApp abstraction · barcode/QR · occupancy/revenue/TAT/expiry dashboards. Anything touching frozen prints stays out unless you approve the diff.

---

## 8. Items needing your decision (accumulated)

1. **Palette:** **DECIDED 2026-12-10 — Option A "Clinical Teal"** (owner-approved). App UI only; frozen print palette unchanged. Needed before Phase 5.
2. **Hosting/DB:** confirm Hostinger VPS + stay-on-Neon vs VPS-local Postgres (affects Phase 1 compose + backup target). No change made.
3. **Backup targets:** RPO/RTO confirmation + off-site location for encrypted dumps (Phase 1).
4. **Financial-year invoice numbering reset:** proposed only, not applied (would change a frozen format — your call).
5. **Encryption of existing columns:** propose-only in Phase 3; new-field encryption needs your go-ahead per field.
6. **Push policy:** Phase 0 additions (this file, baselines, two generator scripts) are committed locally only until you approve.

## 9. Phase 0 preservation report
- Application code changed: **none** (only added: this document, `docs/baselines/frozen-tables-baseline.json`, `docs/baselines/print-snapshots/*.html`, `backend/scripts/frozen-baseline.ts`, `frontend/scripts/print-snapshots.tsx`).
- Print/PDF snapshot diff: **0** (4/4 pass; PDFs: see §2.2 plan).
- Frozen-table counts/checksums: **unchanged** (baseline `--verify` passes; 780 rows).
- API contracts changed: **none**.
- Pre-existing test failures recorded honestly: 4 (TEST-1) — not introduced by Phase 0.
- **Phase 0 stops here pending your approval of §7/§8.**
