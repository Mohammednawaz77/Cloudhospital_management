import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { generateCode } from '../common/utils/code-generator';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import {
  assertDoctorRecordAccess,
  getDoctorIdForUser,
  isDoctorOnlyActor,
} from '../common/utils/doctor-access';

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pdf: PdfService,
  ) {}

  async list(date?: string, status?: string, search?: string, actor?: AuthenticatedUser) {
    const where: Prisma.AppointmentWhereInput = {};
    if (status) where.status = status;

    if (
      actor &&
      actor.roles.includes('DOCTOR') &&
      !actor.roles.includes('SUPER_ADMIN') &&
      !actor.roles.includes('RECEPTIONIST')
    ) {
      const doc = await this.prisma.doctor.findFirst({
        where: { staff: { userId: actor.id } },
        select: { id: true },
      });
      if (!doc) return [];
      where.doctorId = doc.id;
    }

    if (date) {
      const start = new Date(date);
      start.setHours(0, 0, 0, 0);
      const end = new Date(date);
      end.setHours(23, 59, 59, 999);
      where.scheduledAt = { gte: start, lte: end };
    }
    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { appointmentCode: { contains: q, mode: 'insensitive' } },
        { patient: { firstName: { contains: q, mode: 'insensitive' } } },
        { patient: { lastName: { contains: q, mode: 'insensitive' } } },
        { patient: { patientCode: { contains: q, mode: 'insensitive' } } },
      ];
    }

    return this.prisma.appointment.findMany({
      where,
      orderBy: { scheduledAt: 'asc' },
      take: 100,
      include: {
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, phone: true, ageYears: true, gender: true } },
        doctor: {
          select: {
            id: true,
            qualification: true,
            specialization: true,
            consultationFee: true,
            staff: { select: { firstName: true, lastName: true } },
          },
        },
        department: { select: { id: true, name: true } },
        payments: {
          orderBy: { paidAt: 'desc' },
          take: 1,
          select: {
            id: true,
            receiptNumber: true,
            amount: true,
            receiptSnapshotJson: true,
            paymentMethod: { select: { name: true } },
          },
        },
      },
    });
  }

  async getDoctorAvailability(doctorId: string, dateParam?: string) {
    const doctor = await this.prisma.doctor.findUnique({
      where: { id: doctorId },
      include: {
        staff: { select: { firstName: true, lastName: true, status: true } },
        department: { select: { id: true, name: true } },
      },
    });
    if (!doctor) throw new NotFoundException('Doctor not found');

    const target = dateParam ? new Date(dateParam) : new Date();
    const start = new Date(target);
    start.setHours(0, 0, 0, 0);
    const end = new Date(target);
    end.setHours(23, 59, 59, 999);

    const booked = await this.prisma.appointment.findMany({
      where: {
        doctorId,
        scheduledAt: { gte: start, lte: end },
        status: { notIn: ['CANCELLED', 'NO_SHOW'] },
      },
      orderBy: { scheduledAt: 'asc' },
      select: { id: true, appointmentCode: true, scheduledAt: true, status: true },
    });

    return {
      doctorId: doctor.id,
      doctorName: `Dr. ${doctor.staff.firstName} ${doctor.staff.lastName}`,
      isAvailable: doctor.isAvailable && doctor.staff.status === 'ACTIVE',
      consultationFee: Number(doctor.consultationFee),
      scheduleJson: doctor.scheduleJson,
      bookedSlots: booked,
    };
  }

  async create(
    input: {
      patientId: string;
      doctorId: string;
      departmentId: string;
      scheduledAt: string;
      reason?: string;
      notes?: string;
      createInvoice?: boolean;
      paymentMethodId?: string;
      amountPaid?: number;
      discount?: number;
      otherCharges?: number;
      referenceNo?: string;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const doctor = await this.prisma.doctor.findUnique({
      where: { id: input.doctorId },
      include: {
        staff: { select: { firstName: true, lastName: true, status: true, deletedAt: true } },
        department: { select: { id: true, name: true } },
      },
    });
    if (!doctor || doctor.staff.status !== 'ACTIVE' || doctor.staff.deletedAt !== null) {
      throw new BadRequestException('Selected doctor is not active or does not exist');
    }

    const patient = await this.prisma.patient.findFirst({
      where: { id: input.patientId, deletedAt: null },
    });
    if (!patient) throw new NotFoundException('Patient not found');

    const shouldBill =
      Boolean(input.createInvoice) || (input.amountPaid !== undefined && input.amountPaid > 0);

    const result = await this.prisma.$transaction(async (tx) => {
      const appt = await tx.appointment.create({
        data: {
          appointmentCode: generateCode('APT'),
          patientId: input.patientId,
          doctorId: doctor.id,
          departmentId: doctor.departmentId,
          scheduledAt: new Date(input.scheduledAt),
          status: 'SCHEDULED',
          reason: input.reason || null,
          notes: input.notes || null,
        },
        include: {
          patient: { select: { patientCode: true, firstName: true, lastName: true, phone: true } },
          doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
          department: { select: { name: true } },
        },
      });

      let invoice: any = null;
      let payment: any = null;

      if (shouldBill) {
        const consultFee = Number(doctor.consultationFee);
        const otherCharges = Number(input.otherCharges ?? 0);
        const subtotal = consultFee + otherCharges;
        const discount = Math.min(subtotal, Number(input.discount ?? 0));
        const totalAmount = Math.max(0, subtotal - discount);
        const paidAmt = Number(input.amountPaid ?? 0);

        if (paidAmt > totalAmount + 0.01) {
          throw new BadRequestException(`Payment (${paidAmt}) exceeds total (${totalAmount})`);
        }
        if (paidAmt > 0 && !input.paymentMethodId) {
          throw new BadRequestException('Payment method is required when recording payment');
        }

        const items = [
          {
            description: `OPD Consultation - Dr. ${doctor.staff.firstName} ${doctor.staff.lastName}`,
            itemType: 'CONSULTATION',
            quantity: 1,
            unitPrice: consultFee,
            lineTotal: consultFee,
          },
        ];
        if (otherCharges > 0) {
          items.push({
            description: 'Registration / Other OPD Charges',
            itemType: 'REGISTRATION',
            quantity: 1,
            unitPrice: otherCharges,
            lineTotal: otherCharges,
          });
        }

        const invStatus =
          paidAmt <= 0 ? 'ISSUED' : paidAmt >= totalAmount - 0.01 ? 'PAID' : 'PARTIAL';

        invoice = await tx.invoice.create({
          data: {
            invoiceNumber: generateCode('INV'),
            patientId: patient.id,
            invoiceType: 'OPD',
            subtotal,
            discount,
            taxAmount: 0,
            totalAmount,
            paidAmount: paidAmt,
            status: invStatus,
            issuedById: actorId,
            items: { create: items },
          },
        });

        if (paidAmt > 0 && input.paymentMethodId) {
          const pm = await tx.paymentMethod.findUnique({ where: { id: input.paymentMethodId } });
          if (!pm) throw new BadRequestException('Invalid payment method');

          const receiptNumber = generateCode('RCP');
          const doctorFullName = `Dr. ${doctor.staff.firstName} ${doctor.staff.lastName}`;
          const snapshot = {
            receiptNumber,
            patientCode: patient.patientCode,
            patientName: `${patient.firstName} ${patient.lastName}`,
            appointmentCode: appt.appointmentCode,
            scheduledAt: appt.scheduledAt.toISOString(),
            doctorId: doctor.id,
            doctorName: doctorFullName,
            doctorQualification: doctor.qualification,
            doctorSpecialization: doctor.specialization,
            departmentName: doctor.department.name,
            consultationFee: consultFee,
            otherCharges,
            discount,
            totalAmount,
            amountPaid: paidAmt,
            totalPaidOnInvoice: paidAmt,
            outstandingBalance: Math.max(0, totalAmount - paidAmt),
            paymentMethod: pm.name,
            paymentStatus: invStatus,
          };

          payment = await tx.payment.create({
            data: {
              receiptNumber,
              invoiceId: invoice.id,
              appointmentId: appt.id,
              paymentMethodId: pm.id,
              amount: paidAmt,
              referenceNo: input.referenceNo || null,
              receiptSnapshotJson: snapshot,
              receivedById: actorId,
            },
          });
        }
      }

      return { ...appt, invoice, payment };
    });

    await this.audit.log({
      userId: actorId,
      action: 'APPOINTMENT_CREATED',
      entityType: 'appointment',
      entityId: result.id,
      metadata: { doctorId: doctor.id, hasPayment: Boolean(result.payment) },
      ipAddress,
    });

    return result;
  }

  async getAppointmentReceiptPdf(appointmentId: string, actor?: AuthenticatedUser): Promise<{ buffer: Buffer; filename: string }> {
    let usedBreakGlass = false;
    if (actor && isDoctorOnlyActor(actor)) {
      const apptMeta = await this.prisma.appointment.findUnique({
        where: { id: appointmentId },
        select: { doctorId: true },
      });
      if (!apptMeta) throw new NotFoundException('Appointment not found');
      const ownDocId = await getDoctorIdForUser(this.prisma, actor.id);
      usedBreakGlass = await assertDoctorRecordAccess(
        this.prisma,
        this.audit,
        actor,
        !!ownDocId && apptMeta.doctorId === ownDocId,
        'appointment',
        appointmentId,
      );
    }
    if (actor) {
      await this.audit.log({
        userId: actor.id,
        action: 'PDF_APPOINTMENT_RECEIPT_VIEW',
        entityType: 'appointment',
        entityId: appointmentId,
        metadata: { breakGlass: usedBreakGlass },
      });
    }

    const payment = await this.prisma.payment.findFirst({
      where: { appointmentId },
      orderBy: { paidAt: 'desc' },
      include: {
        paymentMethod: true,
        appointment: {
          include: {
            department: true,
            doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
          },
        },
        invoice: { include: { patient: true } },
      },
    });

    if (payment) {
      const buffer = await this.pdf.generateReceiptPdf(payment);
      return { buffer, filename: `${payment.receiptNumber}.pdf` };
    }

    const appt = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        patient: true,
        department: true,
        doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
      },
    });
    if (!appt) throw new NotFoundException('Appointment not found');

    const fee = Number(appt.doctor.consultationFee);
    const buffer = await this.pdf.generateReceiptPdf({
      receiptNumber: appt.appointmentCode,
      amount: '0.00',
      paidAt: appt.createdAt,
      referenceNo: null,
      receiptSnapshotJson: {
        receiptNumber: appt.appointmentCode,
        appointmentCode: appt.appointmentCode,
        scheduledAt: appt.scheduledAt.toISOString(),
        doctorName: `Dr. ${appt.doctor.staff.firstName} ${appt.doctor.staff.lastName}`,
        doctorQualification: appt.doctor.qualification,
        doctorSpecialization: appt.doctor.specialization,
        departmentName: appt.department.name,
        consultationFee: fee,
        otherCharges: 0,
        discount: 0,
        totalAmount: fee,
        amountPaid: 0,
        totalPaidOnInvoice: 0,
        outstandingBalance: fee,
        paymentStatus: 'UNPAID',
      },
      paymentMethod: { name: 'Pending Payment' },
      appointment: appt,
      invoice: {
        invoiceNumber: 'PENDING',
        totalAmount: fee.toFixed(2),
        paidAmount: '0.00',
        status: 'UNPAID',
        patient: appt.patient,
      },
    });

    return { buffer, filename: `${appt.appointmentCode}_receipt.pdf` };
  }

  async updateStatus(
    id: string,
    status: string,
    scheduledAt: string | undefined,
    actorId: string,
    ipAddress?: string,
  ) {
    const appt = await this.prisma.appointment.findUnique({ where: { id } });
    if (!appt) throw new NotFoundException('Appointment not found');

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.appointment.update({
        where: { id },
        data: {
          status,
          scheduledAt: scheduledAt ? new Date(scheduledAt) : appt.scheduledAt,
          checkedInAt: status === 'CHECKED_IN' ? new Date() : appt.checkedInAt,
        },
      });

      if (status === 'CHECKED_IN') {
        const existingEnc = await tx.encounter.findFirst({ where: { appointmentId: id } });
        if (!existingEnc) {
          await tx.encounter.create({
            data: {
              encounterCode: generateCode('OPD'),
              patientId: appt.patientId,
              appointmentId: appt.id,
              type: 'OPD',
              status: 'OPEN',
            },
          });
        }
      }
      return res;
    });

    await this.audit.log({
      userId: actorId,
      action: `APPOINTMENT_${status}`,
      entityType: 'appointment',
      entityId: id,
      ipAddress,
    });

    return updated;
  }
}
