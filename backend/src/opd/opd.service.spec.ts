jest.mock('pdfkit', () => jest.fn());

import { ForbiddenException } from '@nestjs/common';
import { OpdService } from './opd.service';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';

describe('Phase 5: OpdService & Prescription PDF', () => {
  const mockAudit = { log: jest.fn().mockResolvedValue(undefined) } as any;
  const mockPdf = {
    generatePrescriptionPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4 rx')),
  } as any;

  const docActor: AuthenticatedUser = {
    id: 'u-doc1',
    username: 'doctor01',
    fullName: 'Dr. Ananya Rao',
    email: null,
    roles: ['DOCTOR'],
    permissions: ['opd:read', 'opd:write'],
    sessionId: 's-1',
    mustChangePassword: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('blocks a doctor from creating a consultation under another doctor ID', async () => {
    const prisma = {
      doctor: { findFirst: jest.fn().mockResolvedValue({ id: 'doc-1' }) },
    } as any;

    const service = new OpdService(prisma, mockAudit, mockPdf);
    await expect(
      service.createConsultation(
        {
          encounterId: 'enc-1',
          patientId: 'p-1',
          doctorId: 'doc-OTHER',
          chiefComplaint: 'Fever',
        },
        docActor,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('creates consultation, prescription, lab order, and completes linked appointment', async () => {
    const prisma: any = {
      doctor: { findFirst: jest.fn().mockResolvedValue({ id: 'doc-1' }) },
      encounter: {
        findUnique: jest.fn().mockResolvedValue({ id: 'enc-1', appointmentId: 'appt-1' }),
        update: jest.fn().mockResolvedValue({}),
      },
      appointment: { update: jest.fn().mockResolvedValue({}) },
      consultation: {
        create: jest.fn().mockResolvedValue({ id: 'cons-1' }),
      },
      prescription: { create: jest.fn().mockResolvedValue({ id: 'rx-1' }) },
      labTest: { findMany: jest.fn().mockResolvedValue([{ id: 'lt-1', price: 450 }]) },
      labOrder: { create: jest.fn().mockResolvedValue({ id: 'lo-1' }) },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(prisma)),
    };

    const service = new OpdService(prisma, mockAudit, mockPdf);
    const res = await service.createConsultation(
      {
        encounterId: 'enc-1',
        patientId: 'p-1',
        doctorId: 'doc-1',
        chiefComplaint: 'High fever',
        diagnosis: 'Viral pyrexia',
        vitalsJson: { BP: '120/80', Temp: '101F' },
        prescriptionItems: [
          {
            medicineName: 'Dolo 500',
            dosage: '500mg',
            frequency: '1-0-1',
            duration: '5 days',
            quantity: 10,
          },
        ],
        labTestIds: ['lt-1'],
      },
      docActor,
    );

    expect(res.id).toBe('cons-1');
    expect(prisma.prescription.create).toHaveBeenCalled();
    expect(prisma.labOrder.create).toHaveBeenCalled();
    expect(prisma.appointment.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'appt-1' }, data: { status: 'COMPLETED' } }),
    );
  });

  it('generates prescription PDF for authorized doctor', async () => {
    const prisma = {
      doctor: { findFirst: jest.fn().mockResolvedValue({ id: 'doc-1' }) },
      prescription: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'rx-12345678',
          createdAt: new Date(),
          notes: null,
          patient: { patientCode: 'PAT-1', firstName: 'Ravi', lastName: 'Kumar', gender: 'Male', ageYears: 32, phone: '999' },
          items: [],
          consultation: {
            doctorId: 'doc-1',
            chiefComplaint: 'Fever',
            diagnosis: 'Viral',
            treatmentPlan: null,
            followUpDate: null,
            vitalsJson: null,
            doctor: {
              qualification: 'MBBS, MD',
              specialization: 'General Medicine',
              registrationNumber: 'KMC-123',
              staff: { firstName: 'Ananya', lastName: 'Rao' },
              department: { name: 'General Medicine' },
            },
          },
        }),
      },
    } as any;

    const service = new OpdService(prisma, mockAudit, mockPdf);
    const pdfRes = await service.getPrescriptionPdf('rx-12345678', docActor);
    expect(pdfRes.filename).toBe('RX-RX-12345.pdf');
    expect(mockPdf.generatePrescriptionPdf).toHaveBeenCalled();
  });

  it('createReceptionVisit registers patient, appointment, encounter, and fee snapshot atomically', async () => {
    const prisma: any = {
      doctor: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'doc-1',
          departmentId: 'dept-1',
          consultationFee: 500,
          qualification: 'MBBS, MD',
          specialization: 'General Medicine',
          staff: { firstName: 'Ananya', lastName: 'Rao', status: 'ACTIVE', deletedAt: null },
          department: { id: 'dept-1', name: 'General Medicine' },
        }),
      },
      patient: {
        findFirst: jest.fn().mockResolvedValue(null),
        // nextPatientCode() scans existing PAT- codes inside the tx.
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({
          id: 'p-1',
          patientCode: 'PAT-2026-100',
          firstName: 'Sita',
          lastName: 'Verma',
          ageYears: 29,
          gender: 'Female',
          phone: '9876543210',
        }),
      },
      appointment: {
        create: jest.fn().mockResolvedValue({
          id: 'appt-1',
          appointmentCode: 'APT-2026-100',
          scheduledAt: new Date('2026-12-02T11:20:00Z'),
        }),
      },
      encounter: {
        create: jest.fn().mockResolvedValue({ id: 'enc-1', encounterCode: 'OPD-2026-100' }),
      },
      invoice: {
        create: jest.fn().mockResolvedValue({ id: 'inv-1', invoiceNumber: 'INV-2026-100' }),
      },
      paymentMethod: {
        findFirst: jest.fn().mockResolvedValue({ id: 'pm-cash', name: 'Cash' }),
      },
      payment: {
        create: jest.fn().mockResolvedValue({ id: 'pay-1', receiptNumber: 'RCP-2026-100' }),
      },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(prisma)),
    };

    const service = new OpdService(prisma, mockAudit, mockPdf);
    const res = await service.createReceptionVisit(
      {
        firstName: 'Sita',
        lastName: 'Verma',
        ageYears: 29,
        gender: 'Female',
        phone: '9876543210',
        doctorId: 'doc-1',
        consultationFee: 500,
        amountPaid: 500,
      },
      'u-rec1',
    );

    expect(res.patient.patientCode).toBe('PAT-2026-100');
    expect(res.doctor.name).toBe('Dr. Ananya Rao');
    expect(res.billing.consultationFee).toBe(500);
    expect(res.billing.paymentStatus).toBe('PAID');
    expect(res.billing.balance).toBe(0);
  });
});
