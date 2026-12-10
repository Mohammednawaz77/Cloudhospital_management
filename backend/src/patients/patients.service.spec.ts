import { ConflictException, ForbiddenException } from '@nestjs/common';
import { PatientsService } from './patients.service';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';

describe('Phase 3: PatientsService', () => {
  const mockAudit = { log: jest.fn().mockResolvedValue(undefined) } as any;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('detects potential duplicate patients unless confirmDuplicate is true', async () => {
    const prisma = {
      // nextCode() numbering via codeCounter (service-side).
      codeCounter: {
        upsert: jest.fn().mockImplementation(async (args: any) => ({
          prefix: args.where.prefix,
          value: 2,
        })),
      },
      patient: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'p-1',
          patientCode: 'PAT-2026-001',
          firstName: 'Ravi',
          lastName: 'Kumar',
          phone: '9876543210',
        }),
        create: jest.fn().mockResolvedValue({
          id: 'p-2',
          patientCode: 'PAT-2026-002',
          firstName: 'Ravi',
          lastName: 'Kumar',
          phone: '9876543210',
        }),
      },
    } as any;

    const service = new PatientsService(prisma, mockAudit);

    await expect(
      service.create(
        { firstName: 'Ravi', lastName: 'Kumar', gender: 'Male', phone: '9876543210' },
        'u-rec',
      ),
    ).rejects.toThrow(ConflictException);

    const created = await service.create(
      {
        firstName: 'Ravi',
        lastName: 'Kumar',
        gender: 'Male',
        phone: '9876543210',
        confirmDuplicate: true,
      },
      'u-rec',
    );
    expect(created.patientCode).toBe('PAT-2026-002');
  });

  it('blocks Doctor from viewing unassigned patient records (403)', async () => {
    const prisma = {
      doctor: { findFirst: jest.fn().mockResolvedValue({ id: 'doc-1' }) },
      patient: { findFirst: jest.fn().mockResolvedValue(null) },
      // Phase 3: break-glass grant lookup on the doctor-scope check.
      auditLog: { findFirst: jest.fn().mockResolvedValue(null) },
    } as any;

    const service = new PatientsService(prisma, mockAudit);
    const doctorActor: AuthenticatedUser = {
      id: 'u-doc',
      username: 'doctor01',
      fullName: 'Dr. Ananya Rao',
      email: null,
      roles: ['DOCTOR'],
      permissions: ['patients:read'],
      sessionId: 's-1',
      mustChangePassword: false,
    };

    await expect(service.getById('p-unassigned', doctorActor)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('redacts sensitive clinical history for Receptionist', async () => {
    const prisma = {
      patient: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'p-1',
          patientCode: 'PAT-2026-001',
          firstName: 'Ravi',
          lastName: 'Kumar',
          phone: '9876543210',
          allergies: 'Penicillin',
          medicalHistory: 'Asthma',
        }),
      },
    } as any;

    const service = new PatientsService(prisma, mockAudit);
    const recepActor: AuthenticatedUser = {
      id: 'u-rec',
      username: 'reception01',
      fullName: 'Priya Nair',
      email: null,
      roles: ['RECEPTIONIST'],
      permissions: ['patients:read', 'billing:read'],
      sessionId: 's-2',
      mustChangePassword: false,
    };

    const res = await service.getById('p-1', recepActor);
    expect(res.allergies).toBeNull();
    expect(res.medicalHistory).toBeNull();
  });
});
