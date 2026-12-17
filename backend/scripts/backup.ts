/**
 * ENCRYPTED BACKUP (Phase 1) — logical, portable, restore-proven.
 * ---------------------------------------------------------------
 * Dumps every table to JSON, gzips, encrypts with AES-256-GCM
 * (key = scrypt(BACKUP_PASSPHRASE)), writes
 * deployment/backups/cloudhospital_<ts>.json.enc, records a BackupLog
 * row, and prunes files older than BACKUP_RETENTION_DAYS (default 30).
 *
 * This complements pg_dump (deployment/backups/backup.sh): the Node
 * dump is the mechanism proven in Phase 1 drills because it needs only
 * the app's own Prisma client (no pg_dump binary required in-container).
 *
 * Usage (from backend/):
 *   BACKUP_PASSPHRASE=... npx tsx scripts/backup.ts
 * Env: DATABASE_URL (or ../.env), BACKUP_PASSPHRASE (required),
 *      BACKUP_DIR (default ../../deployment/backups),
 *      BACKUP_RETENTION_DAYS (default 30).
 * RPO <= 24h (nightly cron), RTO <= 4h (documented drill in RUNBOOK).
 */
import { PrismaClient } from '@prisma/client';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';

const TABLES = [
  'permissions', 'roles', 'users', 'user_roles', 'role_permissions',
  'sessions', 'password_reset_tokens',
  'hospital_settings', 'hospital_services', 'system_settings',
  'departments', 'staff', 'doctors', 'patients',
  'payment_methods', 'suppliers', 'wards', 'beds',
  'appointments', 'encounters', 'consultations', 'prescriptions',
  'prescription_items', 'admissions', 'bed_allocations', 'vital_records',
  'nursing_notes', 'medication_administrations',
  'lab_categories', 'lab_tests', 'lab_test_parameters', 'lab_orders',
  'lab_order_items', 'lab_samples', 'lab_results', 'lab_result_parameters',
  'lab_verifications', 'medicines', 'purchase_orders', 'purchase_items',
  'medicine_batches', 'stock_movements', 'stock_adjustments',
  'pharmacy_sales', 'pharmacy_sale_items', 'sales_returns',
  'invoices', 'invoice_items', 'payments', 'refunds', 'expenses',
  'audit_logs', 'backup_logs', 'code_counters', 'idempotency_keys',
];

function readDatabaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  for (const rel of ['../../.env', '../.env', '.env']) {
    const file = path.resolve(__dirname, rel);
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*DATABASE_URL\s*=\s*(.+)\s*$/);
      if (m) return m[1].trim().replace(/^"|"$/g, '');
    }
  }
  throw new Error('DATABASE_URL not found');
}

function replacer(_key: string, val: any): any {
  if (val instanceof Date) return { __date: val.toISOString() };
  if (typeof val === 'bigint') return { __bigint: val.toString() };
  if (Buffer.isBuffer(val)) return { __buf: val.toString('base64') };
  return val;
}

async function main() {
  const passphrase = process.env.BACKUP_PASSPHRASE;
  if (!passphrase || passphrase.length < 12) {
    throw new Error('BACKUP_PASSPHRASE env var required (min 12 chars)');
  }
  const backupDir = process.env.BACKUP_DIR
    ? path.resolve(process.env.BACKUP_DIR)
    : path.resolve(__dirname, '..', '..', 'deployment', 'backups');
  fs.mkdirSync(backupDir, { recursive: true });

  const prisma = new PrismaClient({ datasources: { db: { url: readDatabaseUrl() } } });
  let backupLogId: string | undefined;
  try {
    backupLogId = await prisma.backupLog
      .create({ data: { fileName: 'pending', status: 'STARTED', triggeredBy: 'scripts/backup.ts' } })
      .then((r) => r.id)
      .catch(() => undefined);

    const tables: Record<string, unknown[]> = {};
    let totalRows = 0;
    for (const table of TABLES) {
      try {
        const rows = await prisma.$queryRawUnsafe<any[]>(`SELECT * FROM "${table}"`);
        tables[table] = rows;
        totalRows += rows.length;
      } catch (err: any) {
        if (err?.code === 'P2021' || String(err?.message ?? '').includes('42P01')) {
          tables[table] = []; // table not created yet (pre-migration)
          continue;
        }
        throw err;
      }
    }

    const plain = JSON.stringify({ generatedAt: new Date().toISOString(), tables }, replacer);
    const gz = zlib.gzipSync(Buffer.from(plain, 'utf8'));

    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = crypto.scryptSync(passphrase, salt, 32);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(gz), cipher.final()]);
    const tag = cipher.getAuthTag();

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const fileName = `cloudhospital_${stamp}.json.enc`;
    const filePath = path.join(backupDir, fileName);
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        v: 1,
        createdAt: new Date().toISOString(),
        rows: totalRows,
        salt: salt.toString('base64'),
        iv: iv.toString('base64'),
        tag: tag.toString('base64'),
        data: enc.toString('base64'),
      }),
    );

    // Retention pruning.
    const retentionDays = Number(process.env.BACKUP_RETENTION_DAYS || 30);
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    let pruned = 0;
    for (const f of fs.readdirSync(backupDir)) {
      if (!f.endsWith('.json.enc')) continue;
      const p = path.join(backupDir, f);
      if (fs.statSync(p).mtimeMs < cutoff) {
        fs.unlinkSync(p);
        pruned++;
      }
    }

    const size = fs.statSync(filePath).size;
    if (backupLogId) {
      await prisma.backupLog
        .update({
          where: { id: backupLogId },
          data: { fileName, sizeBytes: BigInt(size), status: 'COMPLETED', completedAt: new Date() },
        })
        .catch(() => undefined);
    }
    console.log(`Backup written: ${filePath} (${size} bytes, ${totalRows} rows, pruned ${pruned} old file(s))`);
  } catch (err) {
    if (backupLogId) {
      await prisma.backupLog
        .update({ where: { id: backupLogId }, data: { status: 'FAILED', completedAt: new Date() } })
        .catch(() => undefined);
    }
    throw err;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error('backup failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
