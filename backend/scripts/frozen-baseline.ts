/**
 * FROZEN-TABLE BASELINE (Phase 0, read-only)
 * ------------------------------------------
 * Computes row counts + SHA-256 checksums for every table holding frozen
 * production data (see docs/PRODUCTION_READINESS.md, Section 1B).
 *
 * READ-ONLY: performs SELECTs only. Never writes to the database.
 *
 * Usage (from backend/):
 *   npx tsx scripts/frozen-baseline.ts            # generate baseline JSON
 *   npx tsx scripts/frozen-baseline.ts --verify   # compare vs stored baseline
 *
 * Exit code 0 = baseline matches (verify mode) / baseline written.
 * Exit code 1 = mismatch found (verify mode) or error.
 *
 * DATABASE_URL is read from ../.env (repo root) so the script also works
 * when backend/.env is absent. Nothing is printed except table-level
 * counts and hashes (no row data, no PHI).
 */
import { PrismaClient } from '@prisma/client';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

const BASELINE_PATH = path.resolve(__dirname, '..', '..', 'docs', 'baselines', 'frozen-tables-baseline.json');

/** table -> deterministic ORDER BY columns (all columns of composite PKs). */
const TABLES: Record<string, string> = {
  users: 'id',
  roles: 'id',
  permissions: 'id',
  user_roles: 'user_id, role_id',
  role_permissions: 'role_id, permission_id',
  sessions: 'id',
  password_reset_tokens: 'id',
  hospital_settings: 'id',
  hospital_services: 'id',
  departments: 'id',
  staff: 'id',
  doctors: 'id',
  patients: 'id',
  appointments: 'id',
  encounters: 'id',
  consultations: 'id',
  prescriptions: 'id',
  prescription_items: 'id',
  wards: 'id',
  beds: 'id',
  admissions: 'id',
  vital_records: 'id',
  nursing_notes: 'id',
  medication_administrations: 'id',
  bed_allocations: 'id',
  lab_categories: 'id',
  lab_tests: 'id',
  lab_test_parameters: 'id',
  lab_orders: 'id',
  lab_order_items: 'id',
  lab_samples: 'id',
  lab_results: 'id',
  lab_result_parameters: 'id',
  lab_verifications: 'id',
  medicines: 'id',
  suppliers: 'id',
  purchase_orders: 'id',
  purchase_items: 'id',
  medicine_batches: 'id',
  stock_movements: 'id',
  stock_adjustments: 'id',
  pharmacy_sales: 'id',
  pharmacy_sale_items: 'id',
  sales_returns: 'id',
  payment_methods: 'id',
  invoices: 'id',
  invoice_items: 'id',
  payments: 'id',
  refunds: 'id',
  expenses: 'id',
  audit_logs: 'id',
  system_settings: 'key',
  backup_logs: 'id',
  code_counters: 'prefix',
  idempotency_keys: 'id',
};

function readDatabaseUrl(): string {
  const candidates = [
    process.env.DATABASE_URL,
    ...['../.env', '.env'].map((p) => {
      const abs = path.resolve(__dirname, '..', '..', p.replace('../', ''));
      void abs;
      return undefined as string | undefined;
    }),
  ].filter(Boolean) as string[];
  if (candidates.length) return candidates[0];

  for (const rel of ['../../.env', '../.env', '.env']) {
    const file = path.resolve(__dirname, rel);
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*DATABASE_URL\s*=\s*(.+)\s*$/);
      if (m) return m[1].trim().replace(/^"|"$/g, '');
    }
  }
  throw new Error('DATABASE_URL not found (env or ../.env)');
}

function stableStringify(value: unknown): string {
  // Keys are sorted recursively so hashes are insensitive to physical
  // column order (which changes when migrations ADD COLUMN).
  const normalize = (val: any): any => {
    if (val instanceof Date) return { __date: val.toISOString() };
    if (typeof val === 'bigint') return { __bigint: val.toString() };
    if (Buffer.isBuffer(val)) return { __buf: val.toString('base64') };
    if (Array.isArray(val)) return val.map(normalize);
    if (val && typeof val === 'object') {
      // Decimal.js instances expose toJSON -> string; keep their value.
      if (typeof val.toJSON === 'function' && val.constructor?.name === 'Decimal') return val.toJSON();
      const out: Record<string, any> = {};
      for (const k of Object.keys(val).sort()) out[k] = normalize(val[k]);
      return out;
    }
    return val;
  };
  return JSON.stringify(normalize(value));
}

async function compute(prisma: PrismaClient): Promise<Record<string, { count: number; sha256: string }>> {
  const out: Record<string, { count: number; sha256: string }> = {};
  for (const [table, orderBy] of Object.entries(TABLES)) {
    let rows: any[];
    try {
      rows = await prisma.$queryRawUnsafe<any[]>(`SELECT * FROM "${table}" ORDER BY ${orderBy}`);
    } catch (err: any) {
      if (String(err?.message ?? '').includes('42P01')) {
        out[table] = { count: 0, sha256: 'missing-table' };
        continue;
      }
      throw err;
    }
    const hash = crypto.createHash('sha256');
    for (const row of rows) hash.update(stableStringify(row) + '\n');
    out[table] = { count: rows.length, sha256: hash.digest('hex') };
  }
  return out;
}

async function main() {
  const verify = process.argv.includes('--verify');
  const url = readDatabaseUrl();
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    const tables = await compute(prisma);
    if (verify) {
      const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
      let mismatches = 0;
      for (const [table, cur] of Object.entries(tables)) {
        const base = baseline.tables?.[table];
        if (!base || base.count !== cur.count || base.sha256 !== cur.sha256) {
          mismatches++;
          console.log(`CHANGED  ${table}: baseline count=${base?.count} sha=${String(base?.sha256).slice(0, 12)}  current count=${cur.count} sha=${cur.sha256.slice(0, 12)}`);
        }
      }
      if (mismatches) {
        console.log(`\nFAIL: ${mismatches} frozen table(s) differ from baseline ${baseline.generatedAt}.`);
        process.exit(1);
      }
      console.log(`OK: all ${Object.keys(tables).length} frozen tables match baseline (${baseline.generatedAt}).`);
    } else {
      const doc = { generatedAt: new Date().toISOString(), generator: 'backend/scripts/frozen-baseline.ts', tables };
      fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
      fs.writeFileSync(BASELINE_PATH, JSON.stringify(doc, null, 2) + '\n');
      const total = Object.values(tables).reduce((s, t) => s + t.count, 0);
      console.log(`Baseline written: ${BASELINE_PATH}`);
      console.log(`Tables: ${Object.keys(tables).length}, total rows: ${total}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error('frozen-baseline failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
