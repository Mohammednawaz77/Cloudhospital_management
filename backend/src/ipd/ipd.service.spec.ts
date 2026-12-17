jest.mock('pdfkit', () => jest.fn());

import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { IpdService } from './ipd.service';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';

describe('Phase 8: IpdService', () => {
  const mockAudit = { log: jest.fn().mockResolvedValue(undefined) } as any;
  const mockPdf = {
    generateAdmissionPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4 adm')),
    generateDischargeSummaryPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4 dis')),
  } as any;

  const nurseActor: AuthenticatedUser = {
    id: 'u-nurse',
    username: 'nurse01',
    fullName: 'Sunita Deshmukh',
    email: null,
    roles: ['WARD_NURSE'],
    permissions: ['ipd:read', 'ipd:write'],
    sessionId: 's-1',
    mustChangePassword: false,
  };

  const docActor: AuthenticatedUser = {
    id: 'u-doc',
    username: 'doctor01',
    fullName: 'Dr. Ananya Rao',
    email: null,
    roles: ['DOCTOR'],
    permissions: ['ipd:read', 'ipd:write'],
    sessionId: 's-2',
    mustChangePassword: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('prevents allocating an already occupied bed (409)', async () => {
    const prisma: any = {
      bed: { findUnique: jest.fn().mockResolvedValue({ id: 'bed-1', status: 'OCCUPIED' }) },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(prisma)),
    };

    const service = new IpdService(prisma, mockAudit, mockPdf);
    await expect(
      service.admitPatient(
        { patientId: 'p-1', attendingDocId: 'doc-1', bedId: 'bed-1', admissionReason: 'Observation' },
        'u-doc',
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks Ward Nurse from finalizing discharge (403) and allows Doctor to discharge + release bed', async () => {
    const prisma: any = {
      admission: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'adm-1',
          patientId: 'p-1',
          encounterId: 'enc-1',
          status: 'ADMITTED',
          admittedAt: new Date(Date.now() - 2 * 86400000),
        }),
        update: jest.fn().mockResolvedValue({ id: 'adm-1', status: 'DISCHARGED' }),
      },
      bedAllocation: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'alloc-1',
          bedId: 'bed-1',
          bed: { ward: { name: 'General Ward A', dailyRate: 1200 } },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      bed: { update: jest.fn().mockResolvedValue({}) },
      invoice: { create: jest.fn().mockResolvedValue({}) },
      encounter: { update: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(prisma)),
    };

    const service = new IpdService(prisma, mockAudit, mockPdf);

    await expect(service.discharge('adm-1', 'Recovered', nurseActor)).rejects.toThrow(
      ForbiddenException,
    );

    const res = await service.discharge('adm-1', 'Recovered', docActor);
    expect(res.status).toBe('DISCHARGED');
    expect(prisma.bed.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'bed-1' }, data: { status: 'AVAILABLE' } }),
    );
    expect(prisma.invoice.create).toHaveBeenCalled();
  });

  it('blocks clinical notes on discharged admissions (Phase 4)', async () => {
    const prisma: any = {
      admission: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'adm-1',
          status: 'DISCHARGED',
          clinicalNotes: [],
        }),
        update: jest.fn(),
      },
    };
    const service = new IpdService(prisma, mockAudit, mockPdf);
    await expect(
      service.addNote('adm-1', 'PROGRESS', 'late note', 'Dr. Ananya Rao'),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.admission.update).not.toHaveBeenCalled();

    prisma.admission.findUnique.mockResolvedValue({
      id: 'adm-1',
      status: 'ADMITTED',
      clinicalNotes: [],
    });
    prisma.admission.update.mockResolvedValue({ id: 'adm-1' });
    await expect(
      service.addNote('adm-1', 'PROGRESS', 'ok note', 'Dr. Ananya Rao'),
    ).resolves.toBeDefined();
    expect(prisma.admission.update).toHaveBeenCalled();
  });
});
