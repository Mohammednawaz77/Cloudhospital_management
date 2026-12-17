import {
  assertDoctorRecordAccess,
  findActiveBreakGlass,
  getDoctorIdForUser,
  isDoctorOnlyActor,
} from './doctor-access';

const doctorActor: any = { id: 'u-doc', roles: ['DOCTOR'] };
const adminActor: any = { id: 'u-admin', roles: ['SUPER_ADMIN'] };

function fakePrisma(overrides: { docId?: string | null; grant?: boolean } = {}) {
  return {
    doctor: {
      findFirst: jest.fn().mockResolvedValue(
        overrides.docId === null ? null : { id: overrides.docId ?? 'doc-1' },
      ),
    },
    auditLog: {
      findFirst: jest.fn().mockResolvedValue(overrides.grant ? { id: 'g-1' } : null),
    },
  } as any;
}

function fakeAudit() {
  return { log: jest.fn().mockResolvedValue(undefined) } as any;
}

describe('doctor-access (Phase 3 IDOR/break-glass)', () => {
  it('isDoctorOnlyActor matches the lab/rx pattern', () => {
    expect(isDoctorOnlyActor(doctorActor)).toBe(true);
    expect(isDoctorOnlyActor(adminActor)).toBe(false);
    expect(isDoctorOnlyActor({ id: 'x', roles: ['DOCTOR', 'SUPER_ADMIN'] } as any)).toBe(false);
    expect(isDoctorOnlyActor(undefined)).toBe(false);
  });

  it('getDoctorIdForUser resolves via staff link', async () => {
    await expect(getDoctorIdForUser(fakePrisma(), 'u-doc')).resolves.toBe('doc-1');
    await expect(getDoctorIdForUser(fakePrisma({ docId: null }), 'u-doc')).resolves.toBeNull();
  });

  it('non-doctor actors always pass without a grant lookup', async () => {
    const prisma = fakePrisma({ grant: false });
    await expect(
      assertDoctorRecordAccess(prisma, fakeAudit(), adminActor, false, 'invoice', 'inv-1'),
    ).resolves.toBe(false);
    expect(prisma.auditLog.findFirst).not.toHaveBeenCalled();
  });

  it('doctor who owns the record passes', async () => {
    await expect(
      assertDoctorRecordAccess(fakePrisma(), fakeAudit(), doctorActor, true, 'invoice', 'inv-1'),
    ).resolves.toBe(false);
  });

  it('doctor without ownership or grant is forbidden', async () => {
    await expect(
      assertDoctorRecordAccess(
        fakePrisma({ grant: false }),
        fakeAudit(),
        doctorActor,
        false,
        'invoice',
        'inv-1',
      ),
    ).rejects.toThrow(/break-glass/);
  });

  it('active break-glass grant allows and audits BREAK_GLASS_USED', async () => {
    const audit = fakeAudit();
    await expect(
      assertDoctorRecordAccess(fakePrisma({ grant: true }), audit, doctorActor, false, 'invoice', 'inv-1'),
    ).resolves.toBe(true);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'BREAK_GLASS_USED', entityId: 'inv-1' }),
    );
  });

  it('findActiveBreakGlass queries the 15-minute grant window', async () => {
    const prisma = fakePrisma({ grant: true });
    await expect(findActiveBreakGlass(prisma, 'u-doc', 'patient', 'p-1')).resolves.toBe(true);
    const arg = prisma.auditLog.findFirst.mock.calls[0][0];
    expect(arg.where.action).toBe('BREAK_GLASS_GRANTED');
    expect(arg.where.createdAt.gt).toBeInstanceOf(Date);
  });
});
