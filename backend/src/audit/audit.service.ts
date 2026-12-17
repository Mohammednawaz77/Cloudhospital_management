import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditEntryInput {
  userId?: string;
  action: string;
  entityType: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}

// Secrets AND direct PHI identifiers are redacted from audit metadata
// (Phase 3, SEC-9 minimization): audit rows keep entity ids for linkage,
// never names/phones/emails/addresses.
const SENSITIVE_KEYS =
  /password|token|secret|cookie|authorization|phone|email|address|aadhaar|abha|patientname|patient_name|fullname|full_name/i;

function sanitizeMetadata(
  meta?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    clean[k] = SENSITIVE_KEYS.test(k) ? '[REDACTED]' : v;
  }
  return clean;
}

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

function computeEntryHash(input: {
  prevHash: string;
  userId: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAtIso: string;
  metadataJson: string;
}): string {
  return createHash('sha256')
    .update(
      [
        input.prevHash,
        input.userId,
        input.action,
        input.entityType,
        input.entityId,
        input.createdAtIso,
        input.metadataJson,
      ].join('|'),
    )
    .digest('hex');
}

const BREAK_GLASS_ENTITY_TYPES = new Set([
  'patient',
  'lab_order',
  'invoice',
  'pharmacy_sale',
  'appointment',
  'admission',
  'prescription',
]);

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntryInput): Promise<void> {
    const cleanMeta = sanitizeMetadata(entry.metadata);
    const createdAt = new Date();

    // Phase 3 hash chain: each entry commits to the previous entryHash.
    // Best-effort under concurrency (no lock): at hospital scale races are
    // rare and any fork is detectable by re-walking the chain. Rows before
    // Phase 3 have NULL hashes (pre-chain).
    let prevHash = 'GENESIS';
    try {
      const last = await this.prisma.auditLog.findFirst({
        where: { entryHash: { not: null } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { entryHash: true },
      });
      if (last?.entryHash) prevHash = last.entryHash;
    } catch {
      // Chain lookup must never break the audited operation.
    }

    const entryHash = computeEntryHash({
      prevHash,
      userId: entry.userId ?? '',
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? '',
      createdAtIso: createdAt.toISOString(),
      // Canonical sorted-key JSON: Postgres jsonb reorders keys on read,
      // so insertion-order stringify would not re-verify. (Phase 3 note:
      // rows written before this canonicalization are a legacy epoch.)
      metadataJson: stableStringify(cleanMeta ?? {}),
    });

    await this.prisma.auditLog.create({
      data: {
        userId: entry.userId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        metadata: (cleanMeta as Prisma.InputJsonValue) ?? Prisma.JsonNull,
        prevHash,
        entryHash,
        ipAddress: entry.ipAddress ?? null,
        createdAt,
      },
    });
  }

  /**
   * Phase 3 break-glass: a clinician declares a mandatory reason to access
   * a record outside their normal ownership scope for 15 minutes. The
   * grant itself is the audit entry; subsequent use is audited as
   * BREAK_GLASS_USED by the access checks. Validates the record exists.
   */
  async grantBreakGlass(input: {
    userId: string;
    entityType: string;
    entityId: string;
    reason: string;
    ipAddress?: string;
  }): Promise<{ granted: true; expiresAt: string }> {
    if (!BREAK_GLASS_ENTITY_TYPES.has(input.entityType)) {
      throw new BadRequestException('Unsupported break-glass entity type');
    }
    const exists = await this.entityExists(input.entityType, input.entityId);
    if (!exists) {
      throw new BadRequestException('Record not found for break-glass access');
    }

    await this.log({
      userId: input.userId,
      action: 'BREAK_GLASS_GRANTED',
      entityType: input.entityType,
      entityId: input.entityId,
      metadata: { reason: input.reason.slice(0, 500), windowMinutes: 15 },
      ipAddress: input.ipAddress,
    });

    return {
      granted: true,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    };
  }

  private async entityExists(entityType: string, entityId: string): Promise<boolean> {
    const model = {
      patient: this.prisma.patient,
      lab_order: this.prisma.labOrder,
      invoice: this.prisma.invoice,
      pharmacy_sale: this.prisma.pharmacySale,
      appointment: this.prisma.appointment,
      admission: this.prisma.admission,
      prescription: this.prisma.prescription,
    }[entityType] as { findUnique(args: unknown): Promise<unknown> } | undefined;
    if (!model) return false;
    const found = await model.findUnique({
      where: { id: entityId },
      select: { id: true },
    });
    return found !== null;
  }

  async exportCsv(): Promise<string> {
    const rows = await this.prisma.auditLog.findMany({
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 50000,
      include: {
        user: { select: { username: true } },
      },
    });
    const esc = (v: unknown): string => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      'id,createdAt,userId,username,action,entityType,entityId,ipAddress,prevHash,entryHash,metadata',
      ...rows.map((r) =>
        [
          r.id,
          r.createdAt.toISOString(),
          r.userId ?? '',
          r.user?.username ?? '',
          r.action,
          r.entityType,
          r.entityId ?? '',
          r.ipAddress ?? '',
          r.prevHash ?? '',
          r.entryHash ?? '',
          r.metadata ? JSON.stringify(r.metadata) : '',
        ]
          .map(esc)
          .join(','),
      ),
    ];
    return lines.join('\n');
  }

  async list(page = 1, limit = 25, action?: string) {
    const take = Math.min(Math.max(limit, 1), 100);
    const skip = (Math.max(page, 1) - 1) * take;
    const where: Prisma.AuditLogWhereInput = action
      ? { action: { contains: action, mode: 'insensitive' } }
      : {};

    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          user: {
            select: { id: true, username: true, fullName: true },
          },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      limit: take,
      totalPages: Math.ceil(total / take),
    };
  }
}
