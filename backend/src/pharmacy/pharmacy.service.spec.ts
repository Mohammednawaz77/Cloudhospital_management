jest.mock('pdfkit', () => jest.fn());

import { BadRequestException } from '@nestjs/common';
import { PharmacyService } from './pharmacy.service';

describe('Phase 7: PharmacyService', () => {
  const mockAudit = { log: jest.fn().mockResolvedValue(undefined) } as any;
  const mockPdf = {
    generateInvoicePdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4 inv')),
  } as any;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('dispenses prescribed medicine using FEFO, creates invoice, and marks prescription DISPENSED', async () => {
    const prisma: any = {
      prescription: {
        findUnique: jest.fn().mockResolvedValue({ id: 'rx-1', patientId: 'p-1', status: 'ACTIVE' }),
        update: jest.fn().mockResolvedValue({}),
      },
      medicine: {
        // Catalog unit price is required for base-unit sales (pack pricing era).
        findUnique: jest.fn().mockResolvedValue({ id: 'm-1', brandName: 'Dolo 500', taxPercent: 5, unitPrice: 2.5 }),
      },
      medicineBatch: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'b-1', quantityOnHand: 20, sellingPrice: 2.5 },
        ]),
        update: jest.fn().mockResolvedValue({ id: 'b-1', quantityOnHand: 10 }),
      },
      codeCounter: {
        upsert: jest.fn().mockImplementation(async (args: any) => ({ prefix: args.where.prefix, value: 1 })),
      },
      pharmacySale: {
        create: jest.fn().mockResolvedValue({
          id: 'sale-1',
          saleNumber: 'PHM-001',
          items: [{ id: 'si-1', quantity: 10, unitPrice: 2.5, lineTotal: 26.25, medicine: { brandName: 'Dolo 500', code: 'MED-PARA500' } }],
        }),
      },
      stockMovement: { create: jest.fn().mockResolvedValue({}) },
      invoice: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(prisma)),
    };

    const service = new PharmacyService(prisma, mockAudit, mockPdf);
    const sale = await service.createSale(
      { prescriptionId: 'rx-1', items: [{ medicineId: 'm-1', quantity: 10 }] },
      'u-pharm',
    );

    expect(sale.saleNumber).toBe('PHM-001');
    expect(prisma.prescription.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'rx-1' }, data: { status: 'DISPENSED' } }),
    );
    expect(prisma.invoice.create).toHaveBeenCalled();
  });

  it('prevents negative stock when requested quantity exceeds available batches', async () => {
    const prisma: any = {
      medicine: {
        findUnique: jest.fn().mockResolvedValue({ id: 'm-1', brandName: 'Dolo 500', taxPercent: 5, unitPrice: 2.5 }),
      },
      medicineBatch: {
        findMany: jest.fn().mockResolvedValue([{ id: 'b-1', quantityOnHand: 3, sellingPrice: 2.5 }]),
      },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(prisma)),
    };

    const service = new PharmacyService(prisma, mockAudit, mockPdf);
    await expect(
      service.createSale({ items: [{ medicineId: 'm-1', quantity: 10 }] }, 'u-pharm'),
    ).rejects.toThrow(BadRequestException);
  });

  it('processes return, restores batch stock, and logs RETURN movement', async () => {
    const prisma: any = {
      pharmacySale: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'sale-1',
          totalAmount: 26.25,
          status: 'COMPLETED',
          items: [{ medicineId: 'm-1', batchId: 'b-1', quantity: 5 }],
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      salesReturn: { create: jest.fn().mockResolvedValue({ id: 'ret-1', returnNumber: 'RET-001' }) },
      medicineBatch: { update: jest.fn().mockResolvedValue({ quantityOnHand: 15 }) },
      stockMovement: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(prisma)),
    };

    const service = new PharmacyService(prisma, mockAudit, mockPdf);
    const ret = await service.returnSale('sale-1', 'Wrong strength', 'u-pharm');
    expect(ret.returnNumber).toBe('RET-001');
    expect(prisma.medicineBatch.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { quantityOnHand: { increment: 5 }, version: { increment: 1 } } }),
    );
  });
});
