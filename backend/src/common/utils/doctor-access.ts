import { ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

/**
 * Phase 3: shared record-level authorization helpers (IDOR sweep, SEC-4).
 * Copies the established lab/prescription pattern: a DOCTOR without
 * SUPER_ADMIN/HOSPITAL_MANAGER scope may only touch records linked to
 * their own Doctor profile — unless an unexpired break-glass grant for
 * that exact record exists (mandatory-reason emergency access, audited).
 */

export interface AuditLoggerLike {
  log(entry: {
    userId?: string;
    action: string;
    entityType: string;
    entityId?: string;
    metadata?: Record<string, unknown>;
    ipAddress?: string;
  }): Promise<void>;
}

export interface DoctorAccessPrismaLike {
  doctor: {
    findFirst(args: unknown): Promise<{ id: string } | null>;
  };
  auditLog: {
    findFirst(args: unknown): Promise<{ id: string } | null>;
  };
}

export const BREAK_GLASS_WINDOW_MS = 15 * 60 * 1000;

export function isDoctorOnlyActor(actor?: AuthenticatedUser): boolean {
  if (!actor) return false;
  return (
    actor.roles.includes('DOCTOR') &&
    !actor.roles.includes('SUPER_ADMIN') &&
    !actor.roles.includes('HOSPITAL_MANAGER')
  );
}

export async function getDoctorIdForUser(
  prisma: DoctorAccessPrismaLike,
  userId: string,
): Promise<string | null> {
  const doc = await prisma.doctor.findFirst({
    where: { staff: { userId } },
    select: { id: true },
  });
  return doc?.id ?? null;
}

export async function findActiveBreakGlass(
  prisma: DoctorAccessPrismaLike,
  userId: string,
  entityType: string,
  entityId: string,
): Promise<boolean> {
  const grant = await prisma.auditLog.findFirst({
    where: {
      userId,
      action: 'BREAK_GLASS_GRANTED',
      entityType,
      entityId,
      createdAt: { gt: new Date(Date.now() - BREAK_GLASS_WINDOW_MS) },
    },
    select: { id: true },
  });
  return grant !== null;
}

/**
 * Throws Forbidden when a doctor-only actor does not own the record and
 * has no break-glass grant. Returns true when access relied on break-glass
 * (caller should surface that in its PHI-read audit metadata).
 */
export async function assertDoctorRecordAccess(
  prisma: DoctorAccessPrismaLike,
  audit: AuditLoggerLike,
  actor: AuthenticatedUser | undefined,
  owns: boolean,
  entityType: string,
  entityId: string,
): Promise<boolean> {
  if (!isDoctorOnlyActor(actor)) return false;
  if (owns) return false;

  const granted = await findActiveBreakGlass(prisma, actor!.id, entityType, entityId);
  if (!granted) {
    throw new ForbiddenException(
      'You are not authorized to access this record. If this is an emergency, use break-glass access with a reason.',
    );
  }

  await audit.log({
    userId: actor!.id,
    action: 'BREAK_GLASS_USED',
    entityType,
    entityId,
    metadata: { via: 'record-access' },
  });
  return true;
}
