# QUARANTINE — DO NOT RUN AGAINST ANY REAL DATABASE

These two scripts were found untracked in the repo root during the Phase 0
audit (docs/PRODUCTION_READINESS.md §3.7). They are kept here ONLY as a
historical record of what was once run against the dev database.

- `backend-seed-lab-tests.ts` — upserts lab tests with `price: 0` and
  `deleteMany`s ALL lab test parameters before recreating them.
- `database-seed-lab-tests.ts` — near-duplicate; BROKEN (references
  undeclared variables, crashes mid-run AFTER the deleteMany).

Running either against the production database would zero admin-entered
lab-test prices and destroy reference ranges. The live lab catalogue in
the database is the frozen source of truth (see
docs/baselines/frozen-tables-baseline.json).
