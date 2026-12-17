/**
 * RESTORE (Phase 1) — decrypts a scripts/backup.ts archive and inserts
 * all rows into the target database (FK-safe order, chunked createMany).
 *
 * SAFETY: refuses to run unless RESTORE_DATABASE_URL is set AND the
 * target `users` table is empty. Never point this at the live database
 * without a fresh backup of it first and a deliberate empty target.
 *
 * Usage (from backend/):
 *   BACKUP_PASSPHRASE=... RESTORE_DATABASE_URL=postgresql://... \
 *     npx tsx scripts/restore.ts <path-to .json.enc>
 */
import { PrismaClient } from '@prisma/client';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as zlib from 'zlib';

/** table -> Prisma delegate access path segments, FK-safe insert order. */
const INSERT_ORDER: Array<[string, string]> = [
  ['permissions', 'permission'],
  ['roles', 'role'],
  ['users', 'user'],
  ['user_roles', 'userRole'],
  ['role_permissions', 'rolePermission'],
  ['sessions', 'session'],
  ['password_reset_tokens', 'passwordResetToken'],
  ['hospital_settings', 'hospitalSetting'],
  ['hospital_services', 'hospitalService'],
  ['system_settings', 'systemSetting'],
  ['departments', 'department'],
  ['staff', 'staff'],
  ['doctors', 'doctor'],
  ['patients', 'patient'],
  ['payment_methods', 'paymentMethod'],
  ['suppliers', 'supplier'],
  ['wards', 'ward'],
  ['beds', 'bed'],
  ['appointments', 'appointment'],
  ['encounters', 'encounter'],
  ['consultations', 'consultation'],
  ['prescriptions', 'prescription'],
  ['prescription_items', 'prescriptionItem'],
  ['admissions', 'admission'],
  ['bed_allocations', 'bedAllocation'],
  ['vital_records', 'vitalRecord'],
  ['nursing_notes', 'nursingNote'],
  ['medication_administrations', 'medicationAdministration'],
  ['lab_categories', 'labCategory'],
  ['lab_tests', 'labTest'],
  ['lab_test_parameters', 'labTestParameter'],
  ['lab_orders', 'labOrder'],
  ['lab_order_items', 'labOrderItem'],
  ['lab_samples', 'labSample'],
  ['lab_results', 'labResult'],
  ['lab_result_parameters', 'labResultParameter'],
  ['lab_verifications', 'labVerification'],
  ['medicines', 'medicine'],
  ['purchase_orders', 'purchaseOrder'],
  ['purchase_items', 'purchaseItem'],
  ['medicine_batches', 'medicineBatch'],
  ['stock_movements', 'stockMovement'],
  ['stock_adjustments', 'stockAdjustment'],
  ['pharmacy_sales', 'pharmacySale'],
  ['pharmacy_sale_items', 'pharmacySaleItem'],
  ['sales_returns', 'salesReturn'],
  ['invoices', 'invoice'],
  ['invoice_items', 'invoiceItem'],
  ['payments', 'payment'],
  ['refunds', 'refund'],
  ['expenses', 'expense'],
  ['audit_logs', 'auditLog'],
  ['backup_logs', 'backupLog'],
  ['code_counters', 'codeCounter'],
  ['idempotency_keys', 'idempotencyKey'],
];

function revive(val: any): any {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    const keys = Object.keys(val);
    if (keys.length === 1 && keys[0] === '__date') return new Date(val.__date);
    if (keys.length === 1 && keys[0] === '__bigint') return BigInt(val.__bigint);
    if (keys.length === 1 && keys[0] === '__buf') return Buffer.from(val.__buf, 'base64');
  }
  if (Array.isArray(val)) return val.map(revive);
  if (val && typeof val === 'object') {
    const out: any = {};
    for (const [k, v] of Object.entries(val)) out[k] = revive(v);
    return out;
  }
  return val;
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('usage: restore.ts <backup .json.enc file>');
  const passphrase = process.env.BACKUP_PASSPHRASE;
  const targetUrl = process.env.RESTORE_DATABASE_URL;
  if (!passphrase) throw new Error('BACKUP_PASSPHRASE required');
  if (!targetUrl) throw new Error('RESTORE_DATABASE_URL required (refusing implicit target)');

  const envelope = JSON.parse(fs.readFileSync(file, 'utf8'));
  const key = crypto.scryptSync(passphrase, Buffer.from(envelope.salt, 'base64'), 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  const gz = Buffer.concat([
    decipher.update(Buffer.from(envelope.data, 'base64')),
    decipher.final(),
  ]);
  const dump = JSON.parse(zlib.gunzipSync(gz).toString('utf8'), (_k, v) => v);
  const tables: Record<string, any[]> = revive(dump.tables) as any;

  const prisma: any = new PrismaClient({ datasources: { db: { url: targetUrl } } });
  try {
    const existingUsers = await prisma.user.count();
    if (existingUsers > 0) {
      throw new Error(`Refusing to restore: target already has ${existingUsers} users (must be empty)`);
    }
    const CASTS: Record<string, string> = {
      uuid: 'uuid',
      'timestamp with time zone': 'timestamptz',
      'timestamp without time zone': 'timestamp',
      date: 'date',
      json: 'jsonb',
      jsonb: 'jsonb',
      numeric: 'numeric',
      bigint: 'bigint',
      integer: 'integer',
      boolean: 'boolean',
    };
    let total = 0;
    for (const [table] of INSERT_ORDER) {
      const rows = tables[table];
      if (!rows || rows.length === 0) continue;
      const typeRows: any[] = await prisma.$queryRawUnsafe(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = '${table}'`,
      );
      const types = new Map<string, string>(typeRows.map((r: any) => [r.column_name, CASTS[r.data_type] ?? '']));
      for (const rawRow of rows) {
        const row: any = rawRow;
        const cols = Object.keys(row);
        const placeholders = cols.map((c, i) => `$${i + 1}${types.get(c) ? '::' + types.get(c) : ''}`).join(', ');
        const values = cols.map((c) => {
          const v = row[c];
          // JSON/JSONB columns arrive as objects; everything else passes
          // through typed (Date/BigInt/Buffer already revived).
          return v !== null && typeof v === 'object' && !(v instanceof Date) && !Buffer.isBuffer(v)
            ? JSON.stringify(v)
            : v;
        });
        await prisma.$executeRawUnsafe(
          `INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
          ...values,
        );
      }
      total += rows.length;
      console.log(`restored ${table}: ${rows.length}`);
    }
    console.log(`Restore complete: ${total} rows into target database.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error('restore failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
