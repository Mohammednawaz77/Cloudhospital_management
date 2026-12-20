jest.mock('pdfkit', () => jest.fn());

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { BillingService } from './billing.service';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';

describe('Phase 9: BillingService', () => {
  const mockAudit = { log: jest.fn().mockResolvedValue(undefined) } as any;
  const mockPdf = {} as any;

  const recepActor: AuthenticatedUser = {
    id: 'u-rec',
    username: 'reception01',
    fullName: 'Priya Nair',
    email: null,
    roles: ['RECEPTIONIST'],
    permissions: ['billing:read', 'billing:write'],
    sessionId: 's-1',
    mustChangePassword: false,
  };

  const accountantActor: AuthenticatedUser = {
    id: 'u-acc',
    username: 'accountant01',
    fullName: 'Manoj Gupta',
    email: null,
    roles: ['ACCOUNTANT'],
    permissions: ['billing:read', 'billing:write', 'billing:refund'],
    sessionId: 's-2',
    mustChangePassword: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('blocks unauthorized discount and computes exact decimal totals on backend', async () => {
    const prisma = {
      invoice: {
        create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'inv-1', ...data })),
      },
      codeCounter: {
        upsert: jest.fn().mockResolvedValue({ prefix: 'OPD-2026', value: 1 }),
      },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(prisma)),
    } as any;

    const service = new BillingService(prisma, mockAudit, mockPdf);

    await expect(
      service.createInvoice(
        {
          patientId: 'p-1',
          invoiceType: 'OPD',
          discount: 50,
          items: [{ description: 'Consult', itemType: 'OPD', quantity: 1, unitPrice: 500 }],
        },
        recepActor,
      ),
    ).rejects.toThrow(ForbiddenException);

    const inv = await service.createInvoice(
      {
        patientId: 'p-1',
        invoiceType: 'OPD',
        discount: 50.1,
        taxPercent: 10,
        items: [{ description: 'Consult', itemType: 'OPD', quantity: 2, unitPrice: 100.15 }],
      },
      accountantActor,
    );

    // subtotal = 200.30, discount = 50.10, taxable = 150.20, tax 10% = 15.02, total = 165.22
    expect(inv.subtotal).toBe(200.3);
    expect(inv.taxAmount).toBe(15.02);
    expect(inv.totalAmount).toBe(165.22);
  });

  it('supports partial payments and prevents overpayment', async () => {
    const prisma: any = {
      invoice: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'inv-1',
          totalAmount: '500.00',
          paidAmount: '200.00',
          creditedAmount: '0.00',
          status: 'PARTIAL',
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      payment: {
        create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'pay-1', ...data })),
      },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(prisma)),
    };

    const service = new BillingService(prisma, mockAudit, mockPdf);

    await expect(
      service.recordPayment({ invoiceId: 'inv-1', paymentMethodId: 'pm-1', amount: 350 }, 'u-acc'),
    ).rejects.toThrow(BadRequestException);

    const pay = await service.recordPayment(
      { invoiceId: 'inv-1', paymentMethodId: 'pm-1', amount: 150 },
      'u-acc',
    );
    expect(pay.amount).toBe(150);
    expect(prisma.invoice.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { paidAmount: 350, status: 'PARTIAL', version: { increment: 1 } } }),
    );
  });

  it('prevents voiding an invoice with active payments', async () => {
    const prisma = {
      invoice: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'inv-1',
          status: 'PARTIAL',
          totalAmount: '500.00',
          paidAmount: '100.00',
          creditedAmount: '0.00',
          version: 1,
        }),
      },
    } as any;

    const service = new BillingService(prisma, mockAudit, mockPdf);
    await expect(service.voidInvoice('inv-1', 'Duplicate', 'u-acc')).rejects.toThrow(
      BadRequestException,
    );
  });
});
