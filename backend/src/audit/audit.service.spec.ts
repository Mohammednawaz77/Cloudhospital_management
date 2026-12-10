import { AuditService } from './audit.service';

function fakePrisma(lastHash: string | null) {
  return {
    auditLog: {
      findFirst: jest.fn().mockResolvedValue(lastHash ? { entryHash: lastHash } : null),
      create: jest.fn().mockResolvedValue({ id: 'a-1' }),
    },
  } as any;
}

describe('AuditService hash chain (Phase 3)', () => {
  it('links entryHash to the previous entry and redacts PHI metadata', async () => {
    const prisma = fakePrisma('a'.repeat(64));
    const service = new AuditService(prisma);

    await service.log({
      userId: 'u-1',
      action: 'PHI_PATIENT_VIEW',
      entityType: 'patient',
      entityId: 'p-1',
      metadata: { phone: '9999999999', patientName: 'Jane', fine: 1 },
      ipAddress: '127.0.0.1',
    });

    const createArg = prisma.auditLog.create.mock.calls[0][0];
    expect(createArg.data.prevHash).toBe('a'.repeat(64));
    expect(createArg.data.entryHash).toMatch(/^[0-9a-f]{64}$/);
    expect(createArg.data.entryHash).not.toBe('a'.repeat(64));
    expect(createArg.data.metadata.phone).toBe('[REDACTED]');
    expect(createArg.data.metadata.patientName).toBe('[REDACTED]');
    expect(createArg.data.metadata.fine).toBe(1);
  });

  it('starts from GENESIS when no chained entry exists', async () => {
    const prisma = fakePrisma(null);
    const service = new AuditService(prisma);
    await service.log({ action: 'AUTH_LOGIN', entityType: 'user' });
    const createArg = prisma.auditLog.create.mock.calls[0][0];
    expect(createArg.data.prevHash).toBe('GENESIS');
  });

  it('produces identical hashes for identical chained inputs', async () => {
    const run = async () => {
      const prisma = fakePrisma('b'.repeat(64));
      const service = new AuditService(prisma);
      jest.useFakeTimers().setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      await service.log({ userId: 'u', action: 'X', entityType: 'user' });
      jest.useRealTimers();
      return prisma.auditLog.create.mock.calls[0][0].data.entryHash;
    };
    await expect(run()).resolves.toBe(await run());
  });
});
