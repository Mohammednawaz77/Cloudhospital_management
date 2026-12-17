jest.mock('pdfkit', () => jest.fn());

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { LaboratoryService } from './laboratory.service';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';

describe('Phase 6: LaboratoryService', () => {
  const mockAudit = { log: jest.fn().mockResolvedValue(undefined) } as any;
  const mockPdf = {
    generateLabReportPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4 lab')),
  } as any;

  const labAdmin: AuthenticatedUser = {
    id: 'u-labadmin',
    username: 'labadmin01',
    fullName: 'Dr. Suresh Kulkarni',
    email: null,
    roles: ['LAB_ADMIN'],
    permissions: ['lab:result_verify'],
    sessionId: 's-1',
    mustChangePassword: false,
  };

  const docActor: AuthenticatedUser = {
    id: 'u-doc1',
    username: 'doctor01',
    fullName: 'Dr. Ananya Rao',
    email: null,
    roles: ['DOCTOR'],
    permissions: ['lab:catalog_read'],
    sessionId: 's-2',
    mustChangePassword: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('blocks a technician from verifying results they entered themselves (403)', async () => {
    const prisma = {
      labResult: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'res-1',
          enteredById: 'u-labadmin',
          labOrderItemId: 'item-1',
          labOrderItem: { labOrderId: 'ord-1' },
        }),
      },
    } as any;

    // Service exempts SUPER_ADMIN/LAB_ADMIN from the self-verify block;
    // a LAB_TECHNICIAN who entered the result must still be blocked.
    const techActor: AuthenticatedUser = {
      ...labAdmin,
      id: 'u-labadmin',
      roles: ['LAB_TECHNICIAN'],
    };

    const service = new LaboratoryService(prisma, mockAudit, mockPdf);
    await expect(
      service.verifyResult('res-1', 'APPROVED', 'ok', techActor),
    ).rejects.toThrow(ForbiddenException);
  });

  it('marks result, item, and order REJECTED when Lab Admin rejects', async () => {
    const prisma: any = {
      labResult: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'res-1',
          enteredById: 'u-tech1',
          labOrderItemId: 'item-1',
          labOrderItem: { labOrderId: 'ord-1' },
        }),
        update: jest.fn().mockResolvedValue({ id: 'res-1', status: 'REJECTED' }),
      },
      labVerification: { create: jest.fn().mockResolvedValue({}) },
      labOrderItem: {
        update: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([{ id: 'item-1', status: 'REJECTED' }]),
      },
      labOrder: { update: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(prisma)),
    };

    const service = new LaboratoryService(prisma, mockAudit, mockPdf);
    const res = await service.verifyResult('res-1', 'REJECTED', 'Hemolyzed sample', labAdmin);
    expect(res.status).toBe('REJECTED');
    expect(prisma.labOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'REJECTED', version: { increment: 1 } } }),
    );
  });

  it('blocks Doctor from downloading unverified lab report', async () => {
    const prisma = {
      labOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ord-1',
          orderNumber: 'LAB-001',
          orderedById: 'u-doc1',
          items: [{ status: 'PENDING_VERIFICATION' }],
        }),
      },
    } as any;

    const service = new LaboratoryService(prisma, mockAudit, mockPdf);
    await expect(service.getOrderReportPdf('ord-1', docActor)).rejects.toThrow(
      BadRequestException,
    );
  });
});
