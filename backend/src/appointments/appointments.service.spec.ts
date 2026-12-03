jest.mock('pdfkit', () => jest.fn());

import { BadRequestException } from '@nestjs/common';
import { AppointmentsService } from './appointments.service';

describe('Phase 4: AppointmentsService & Receipt Snapshot', () => {
  const mockAudit = { log: jest.fn().mockResolvedValue(undefined) } as any;
  const mockPdf = {
    generateReceiptPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4 mock')),
  } as any;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects booking with an inactive doctor', async () => {
    const prisma = {
      doctor: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'doc-1',
          staff: { status: 'INACTIVE', deletedAt: null },
        }),
      },
    } as any;

    const service = new AppointmentsService(prisma, mockAudit, mockPdf);
    await expect(
      service.create(
        {
          patientId: 'p-1',
          doctorId: 'doc-1',
          departmentId: 'dept-1',
          scheduledAt: '2026-12-03T10:00:00Z',
        },
        'u-rec',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('books appointment with backend-calculated fee and immutable doctor receipt snapshot', async () => {
    const prisma: any = {
      doctor: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'doc-1',
          departmentId: 'dept-1',
          consultationFee: 500,
          qualification: 'MBBS, MD (Internal Medicine)',
          specialization: 'General Medicine',
          staff: { firstName: 'Ananya', lastName: 'Rao', status: 'ACTIVE', deletedAt: null },
          department: { id: 'dept-1', name: 'General Medicine' },
        }),
      },
      patient: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'p-1',
          patientCode: 'PAT-2026-001',
          firstName: 'Ravi',
          lastName: 'Kumar',
          phone: '9876543210',
        }),
      },
      appointment: {
        create: jest.fn().mockResolvedValue({
          id: 'appt-1',
          appointmentCode: 'APT-2026-001',
          scheduledAt: new Date('2026-12-03T10:00:00Z'),
        }),
      },
      invoice: {
        create: jest.fn().mockResolvedValue({ id: 'inv-1', invoiceNumber: 'INV-2026-001' }),
      },
      paymentMethod: {
        findUnique: jest.fn().mockResolvedValue({ id: 'pm-cash', name: 'Cash' }),
      },
      payment: {
        create: jest.fn().mockImplementation(async ({ data }: any) => ({
          id: 'pay-1',
          ...data,
        })),
      },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(prisma)),
    };

    const service = new AppointmentsService(prisma, mockAudit, mockPdf);
    const res = await service.create(
      {
        patientId: 'p-1',
        doctorId: 'doc-1',
        departmentId: 'dept-1',
        scheduledAt: '2026-12-03T10:00:00Z',
        createInvoice: true,
        paymentMethodId: 'pm-cash',
        amountPaid: 450,
        discount: 50,
      },
      'u-rec',
    );

    expect(res.payment.appointmentId).toBe('appt-1');
    expect(res.payment.receiptSnapshotJson.doctorName).toBe('Dr. Ananya Rao');
    expect(res.payment.receiptSnapshotJson.totalAmount).toBe(450);
    expect(res.payment.receiptSnapshotJson.outstandingBalance).toBe(0);
  });

  it('generates appointment receipt PDF using stored payment & doctor details', async () => {
    const prisma = {
      payment: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'pay-1',
          receiptNumber: 'RCP-2026-001',
          amount: '500.00',
          paidAt: new Date(),
          referenceNo: null,
          receiptSnapshotJson: {
            doctorName: 'Dr. Ananya Rao',
            departmentName: 'General Medicine',
            appointmentCode: 'APT-2026-001',
            totalAmount: 500,
            amountPaid: 500,
          },
          paymentMethod: { name: 'Cash' },
          appointment: null,
          invoice: {
            invoiceNumber: 'INV-2026-001',
            totalAmount: '500.00',
            paidAmount: '500.00',
            patient: { patientCode: 'PAT-1', firstName: 'Ravi', lastName: 'Kumar', phone: '999' },
          },
        }),
      },
    } as any;

    const service = new AppointmentsService(prisma, mockAudit, mockPdf);
    const pdfRes = await service.getAppointmentReceiptPdf('appt-1');
    expect(pdfRes.filename).toBe('RCP-2026-001.pdf');
    expect(mockPdf.generateReceiptPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        receiptSnapshotJson: expect.objectContaining({ doctorName: 'Dr. Ananya Rao' }),
      }),
    );
  });
});
