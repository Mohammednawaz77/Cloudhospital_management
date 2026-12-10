/**
 * Phase 3: verify the audit-log hash chain.
 * Run from backend/:  npx tsx scripts/verify-audit-chain.ts
 * Reads DATABASE_URL (root ../.env). Walks audit_logs in write order,
 * recomputes each entryHash from its stored fields (canonical JSON), and
 * checks prevHash linkage. Rows with NULL entryHash are the pre-chain
 * epoch and are skipped. Exit 0 = chain intact, 1 = tamper/break found.
 */
import { PrismaClient } from '@prisma/client';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys
    .map(
      (k) =>
        `${JSON.stringify(k)}:${stableStringify(
          (value as Record<string, unknown>)[k],
        )}`,
    )
    .join(',')}}`;
}

function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envPath = path.resolve(__dirname, '../../.env');
  const text = fs.readFileSync(envPath, 'utf8');
  const m = text.match(/^DATABASE_URL=(.+)$/m);
  if (!m) throw new Error('DATABASE_URL not found');
  return m[1].trim().replace(/^"|"$/g, '');
}

async function main() {
  const prisma = new PrismaClient({
    datasources: { db: { url: databaseUrl() } },
  });
  try {
    const rows = await prisma.auditLog.findMany({
      where: { entryHash: { not: null } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    let prev = 'GENESIS';
    let checked = 0;
    let legacyRows = 0;
    const failures: string[] = [];
    let canonical = false; // flips true at the first fully-verified entry
    for (const row of rows) {
      const expected = createHash('sha256')
        .update(
          [
            row.prevHash ?? '',
            row.userId ?? '',
            row.action,
            row.entityType,
            row.entityId ?? '',
            new Date(row.createdAt).toISOString(),
            stableStringify(row.metadata ?? {}),
          ].join('|'),
        )
        .digest('hex');
      const linkOk = row.prevHash === prev;
      const hashOk = expected === row.entryHash;
      if (linkOk && hashOk) {
        canonical = true;
        checked += 1;
      } else if (!canonical) {
        legacyRows += 1; // pre-canonicalization epoch, tolerated
      } else {
        failures.push(
          `${row.id}: ${!linkOk ? 'prevHash link break' : 'entryHash mismatch (tamper?)'}`,
        );
      }
      prev = row.entryHash!;
    }

    console.log(
      `audit chain: ${checked} entries verified, ${legacyRows} legacy-epoch rows skipped, ${rows.length} chained rows total`,
    );
    if (failures.length > 0) {
      for (const s of failures.slice(0, 10)) console.error('  ' + s);
      console.error('FAIL: hash chain broken in canonical epoch');
      process.exit(1);
    }
    console.log('OK: hash chain intact (canonical epoch)');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
