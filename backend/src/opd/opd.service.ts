import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { generateCode } from '../common/utils/code-generator';
import { formatDoctorName } from '../common/utils/doctor-name';
import { nextPatientCode } from '../common/utils/patient-code';
import { istDayBounds } from '../common/utils/hospital-date';
import { assertDoctorRecordAccess } from '../common/utils/doctor-access';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';

@Injectable()
export class OpdService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OpdService.name);
  private closureTimer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pdf: PdfService,
  ) {}

  onModuleInit(): void {
    void this.closeExpiredOpdVisits().catch(() => undefined);
    this.closureTimer = setInterval(() => {
      void this.closeExpiredOpdVisits().catch(() => undefined);
    }, 5 * 60 * 1000);
    this.closureTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.closureTimer) clearInterval(this.closureTimer);
  }

  async closeExpiredOpdVisits(): Promise<number> {
    const { start } = istDayBounds();
    // Phase 2 (OPS-6): transaction-scoped advisory lock so concurrent
    // instances/timers run the sweep at most once. Behavior identical:
    // same predicate, same fields, same version increment; losers skip.
    // (Transaction-scoped = safe behind PgBouncer transaction pooling.)
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtext('cloudhospital_opd_autoclose')::bigint) AS locked`;
      if (!rows[0]?.locked) return 0;
      const res = await tx.encounter.updateMany({
        where: { type: 'OPD', status: 'OPEN', startedAt: { lt: start } },
        data: { status: 'CLOSED', closedAt: new Date(), version: { increment: 1 } },
      });
      if (res.count > 0) {
        this.logger.log(`Auto-closed ${res.count} expired OPD visit(s)`);
      }
      return res.count;
    });
  }

  private isDoctorOnly(actor?: AuthenticatedUser): boolean {
    if (!actor) return false;
    return (
      actor.roles.includes('DOCTOR') &&
      !actor.roles.includes('SUPER_ADMIN') &&
      !actor.roles.includes('HOSPITAL_MANAGER') &&
      !actor.roles.includes('RECEPTIONIST')
    );
  }

  private async getDoctorIdForUser(userId: string): Promise<string | null> {
    const doc = await this.prisma.doctor.findFirst({
      where: { staff: { userId } },
      select: { id: true },
    });
    return doc?.id ?? null;
  }

  async getQueue(actor?: AuthenticatedUser) {
    await this.closeExpiredOpdVisits();

    const { start, end } = istDayBounds();
    const where: Prisma.EncounterWhereInput = {
      type: 'OPD',
      status: 'OPEN',
      startedAt: { gte: start, lt: end },
    };
    if (this.isDoctorOnly(actor) && actor) {
      const doctorId = await this.getDoctorIdForUser(actor.id);
      if (!doctorId) return [];
      where.OR = [
        { appointment: { doctorId } },
        { appointmentId: null },
      ];
    }

    return this.prisma.encounter.findMany({
      where,
      orderBy: { startedAt: 'asc' },
      include: {
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, phone: true, gender: true, ageYears: true } },
        appointment: {
          include: {
            doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
            department: { select: { name: true } },
          },
        },
        consultations: { select: { id: true, diagnosis: true, consultationDate: true } },
      },
    });
  }

  async createWalkInEncounter(patientId: string, actorId: string, ipAddress?: string) {
    const enc = await this.prisma.encounter.create({
      data: {
        encounterCode: generateCode('OPD'),
        patientId,
        type: 'OPD',
        status: 'OPEN',
      },
      include: { patient: true },
    });

    await this.audit.log({
      userId: actorId,
      action: 'OPD_ENCOUNTER_CREATED',
      entityType: 'encounter',
      entityId: enc.id,
      ipAddress,
    });

    return enc;
  }

  async createReceptionVisit(
    input: {
      patientId?: string;
      firstName?: string;
      lastName?: string;
      ageYears?: number;
      dateOfBirth?: string;
      gender?: string;
      phone?: string;
      address?: string;
      city?: string;
      confirmDuplicate?: boolean;
      doctorId: string;
      consultationFee?: number;
      amountPaid?: number;
      paymentMethodId?: string;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const feeEstimate = input.consultationFee ?? 0;
    const shouldCheckPm = input.amountPaid === undefined || Number(input.amountPaid) > 0 || feeEstimate > 0;

    const [doctor, dupPatient, pm] = await Promise.all([
      this.prisma.doctor.findUnique({
        where: { id: input.doctorId },
        include: {
          staff: { select: { firstName: true, lastName: true, status: true, deletedAt: true } },
          department: { select: { id: true, name: true } },
        },
      }),
      !input.patientId && !input.confirmDuplicate && input.firstName?.trim() && input.phone?.trim()
        ? this.prisma.patient.findFirst({
            where: {
              deletedAt: null,
              phone: input.phone.trim(),
              firstName: { equals: input.firstName.trim(), mode: 'insensitive' },
            },
          })
        : Promise.resolve(null),
      shouldCheckPm
        ? input.paymentMethodId
          ? this.prisma.paymentMethod.findUnique({ where: { id: input.paymentMethodId } })
          : this.prisma.paymentMethod.findFirst({ where: { isActive: true }, orderBy: { code: 'asc' } })
        : Promise.resolve(null),
    ]);

    if (!doctor || doctor.staff.status !== 'ACTIVE' || doctor.staff.deletedAt !== null) {
      throw new BadRequestException('Selected doctor is not active or does not exist');
    }

    if (!input.patientId) {
      if (!input.firstName?.trim() || !input.phone?.trim() || !input.gender) {
        throw new BadRequestException('Patient name, gender, and mobile number are required');
      }
      if (dupPatient) {
        throw new ConflictException(
          `Potential duplicate patient: ${dupPatient.firstName} ${dupPatient.lastName} (${dupPatient.patientCode})`,
        );
      }
    }

    const fee = input.consultationFee !== undefined ? Number(input.consultationFee) : Number(doctor.consultationFee);
    const paid = input.amountPaid !== undefined ? Number(input.amountPaid) : fee;
    if (paid > fee + 0.01) {
      throw new BadRequestException('Amount paid cannot exceed consultation fee');
    }

    const now = new Date();
    const doctorFullName = formatDoctorName(doctor.staff.firstName, doctor.staff.lastName);

    const result = await this.prisma.$transaction(
      async (tx) => {
        let patient = input.patientId
          ? await tx.patient.findFirst({ where: { id: input.patientId, deletedAt: null } })
          : null;

        if (input.patientId && !patient) {
          throw new NotFoundException('Selected patient not found');
        }

        if (!patient) {
          patient = await tx.patient.create({
            data: {
              patientCode: await nextPatientCode(tx),
              firstName: input.firstName!.trim(),
              lastName: (input.lastName || '').trim(),
              ageYears: input.ageYears ?? null,
              dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : null,
              gender: input.gender!,
              phone: input.phone!.trim(),
              address: input.address || null,
              city: input.city || null,
            },
          });
        }

        const appointment = await tx.appointment.create({
          data: {
            appointmentCode: generateCode('APT'),
            patientId: patient.id,
            doctorId: doctor.id,
            departmentId: doctor.departmentId,
            scheduledAt: now,
            checkedInAt: now,
            status: 'CHECKED_IN',
            reason: 'OPD Consultation',
          },
        });

        const invStatus = paid <= 0 ? 'ISSUED' : paid >= fee - 0.01 ? 'PAID' : 'PARTIAL';

        const [encounter, invoice] = await Promise.all([
          tx.encounter.create({
            data: {
              encounterCode: generateCode('OPD'),
              patientId: patient.id,
              appointmentId: appointment.id,
              type: 'OPD',
              status: 'OPEN',
            },
          }),
          tx.invoice.create({
            data: {
              invoiceNumber: generateCode('INV'),
              patientId: patient.id,
              invoiceType: 'OPD',
              subtotal: fee,
              discount: 0,
              taxAmount: 0,
              totalAmount: fee,
              paidAmount: paid,
              status: invStatus,
              issuedById: actorId,
              items: {
                create: [
                  {
                    description: `OPD Consultation - ${doctorFullName}`,
                    itemType: 'CONSULTATION',
                    quantity: 1,
                    unitPrice: fee,
                    lineTotal: fee,
                  },
                ],
              },
            },
          }),
        ]);

        let receiptNumber: string | null = null;
        let paymentMethodName = 'Unpaid';
        if (paid > 0 && pm) {
          paymentMethodName = pm.name;
          receiptNumber = generateCode('RCP');
          await tx.payment.create({
            data: {
              receiptNumber,
              invoiceId: invoice.id,
              appointmentId: appointment.id,
              paymentMethodId: pm.id,
              amount: paid,
              receivedById: actorId,
              receiptSnapshotJson: {
                receiptNumber,
                patientCode: patient.patientCode,
                patientName: `${patient.firstName} ${patient.lastName}`.trim(),
                appointmentCode: appointment.appointmentCode,
                scheduledAt: appointment.scheduledAt.toISOString(),
                doctorId: doctor.id,
                doctorName: doctorFullName,
                doctorQualification: doctor.qualification,
                doctorSpecialization: doctor.specialization,
                departmentName: doctor.department.name,
                consultationFee: fee,
                amountPaid: paid,
                totalPaidOnInvoice: paid,
                outstandingBalance: Math.max(0, fee - paid),
                paymentMethod: pm.name,
                paymentStatus: invStatus,
              },
            },
          });
        }

        return {
          patient,
          appointment,
          encounter,
          doctor: {
            id: doctor.id,
            name: doctorFullName,
            qualification: doctor.qualification,
            specialization: doctor.specialization,
            departmentName: doctor.department.name,
          },
          billing: {
            invoiceNumber: invoice.invoiceNumber,
            receiptNumber,
            consultationFee: fee,
            amountPaid: paid,
            balance: Math.max(0, fee - paid),
            paymentStatus: invStatus,
            paymentMethod: paymentMethodName,
          },
        };
      },
      { maxWait: 5000, timeout: 15000 },
    );

    void this.audit.log({
      userId: actorId,
      action: 'RECEPTION_VISIT_CREATED',
      entityType: 'appointment',
      entityId: result.appointment.id,
      metadata: { patientCode: result.patient.patientCode, doctorId: doctor.id },
      ipAddress,
    }).catch(() => undefined);

    return result;
  }

  async listConsultations(actor?: AuthenticatedUser) {
    const where: Prisma.ConsultationWhereInput = {};
    if (this.isDoctorOnly(actor) && actor) {
      const doctorId = await this.getDoctorIdForUser(actor.id);
      if (!doctorId) return [];
      where.doctorId = doctorId;
    }

    return this.prisma.consultation.findMany({
      where,
      orderBy: { consultationDate: 'desc' },
      take: 100,
      include: {
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true } },
        doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
        prescriptions: { include: { items: true } },
      },
    });
  }

  async createConsultation(
    input: {
      encounterId: string;
      patientId: string;
      doctorId: string;
      chiefComplaint: string;
      observations?: string;
      vitalsJson?: Record<string, string | number>;
      diagnosis?: string;
      treatmentPlan?: string;
      followUpDate?: string;
      prescriptionNotes?: string;
      prescriptionItems?: Array<{
        medicineId?: string;
        medicineName: string;
        dosage: string;
        frequency: string;
        duration: string;
        quantity: number;
        instructions?: string;
      }>;
      labTestIds?: string[];
    },
    actor: AuthenticatedUser,
    ipAddress?: string,
  ) {
    if (this.isDoctorOnly(actor)) {
      const ownDocId = await this.getDoctorIdForUser(actor.id);
      if (!ownDocId || ownDocId !== input.doctorId) {
        throw new ForbiddenException('You can only record consultations under your own doctor profile');
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const encounter = await tx.encounter.findUnique({ where: { id: input.encounterId } });
      if (!encounter) throw new NotFoundException('OPD encounter not found');

      const consultation = await tx.consultation.create({
        data: {
          encounterId: input.encounterId,
          patientId: input.patientId,
          doctorId: input.doctorId,
          chiefComplaint: input.chiefComplaint,
          observations: input.observations || null,
          vitalsJson: (input.vitalsJson as Prisma.InputJsonValue) ?? Prisma.JsonNull,
          diagnosis: input.diagnosis || null,
          treatmentPlan: input.treatmentPlan || null,
          followUpDate: input.followUpDate ? new Date(input.followUpDate) : null,
        },
      });

      if (input.prescriptionItems && input.prescriptionItems.length > 0) {
        await tx.prescription.create({
          data: {
            consultationId: consultation.id,
            patientId: input.patientId,
            notes: input.prescriptionNotes || null,
            items: {
              create: input.prescriptionItems.map((item) => ({
                medicineId: item.medicineId || null,
                medicineName: item.medicineName,
                dosage: item.dosage,
                frequency: item.frequency,
                duration: item.duration,
                quantity: item.quantity,
                instructions: item.instructions || null,
              })),
            },
          },
        });
      }

      if (input.labTestIds && input.labTestIds.length > 0) {
        const tests = await tx.labTest.findMany({
          where: { id: { in: input.labTestIds } },
        });
        if (tests.length > 0) {
          await tx.labOrder.create({
            data: {
              orderNumber: generateCode('LAB'),
              patientId: input.patientId,
              encounterId: input.encounterId,
              orderedById: actor.id,
              status: 'ORDERED',
              items: {
                create: tests.map((t) => ({
                  labTestId: t.id,
                  price: t.price,
                  status: 'PENDING',
                })),
              },
            },
          });
        }
      }

      await tx.encounter.update({
        where: { id: input.encounterId },
        data: { status: 'COMPLETED', closedAt: new Date(), version: { increment: 1 } },
      });

      if (encounter.appointmentId) {
        await tx.appointment.update({
          where: { id: encounter.appointmentId },
          data: { status: 'COMPLETED' },
        });
      }

      return consultation;
    });

    await this.audit.log({
      userId: actor.id,
      action: 'CONSULTATION_CREATED',
      entityType: 'consultation',
      entityId: result.id,
      ipAddress,
    });

    return result;
  }

  async closeOpdEncounter(
    encounterId: string,
    actorId: string,
    reason: 'BILLED' | 'LEFT' | 'MISTAKE',
    ipAddress?: string,
    expectedVersion?: number,
  ) {
    const encounter = await this.prisma.encounter.findUnique({ where: { id: encounterId } });
    if (!encounter) throw new NotFoundException('OPD encounter not found');
    if (expectedVersion !== undefined && encounter.version !== expectedVersion) {
      throw new ConflictException('Visit was modified by another user. Please reload and try again.');
    }
    if (encounter.status === 'CLOSED') throw new BadRequestException('Encounter already closed');

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.encounter.update({
        where: { id: encounterId },
        data: { status: 'CLOSED', closedAt: new Date(), version: { increment: 1 } },
      });

      if (encounter.appointmentId) {
        await tx.appointment.update({
          where: { id: encounter.appointmentId },
          data: { status: 'CANCELLED' },
        });
      }

      return { encounterId, reason };
    });

    await this.audit.log({
      userId: actorId,
      action: 'OPD_ENCOUNTER_CLOSED_MANUALLY',
      entityType: 'encounter',
      entityId: encounterId,
      metadata: { reason },
      ipAddress,
    });

    return result;
  }

  async getPrescriptionPdf(
    prescriptionId: string,
    actor: AuthenticatedUser,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const rx = await this.prisma.prescription.findUnique({
      where: { id: prescriptionId },
      include: {
        patient: true,
        items: true,
        consultation: {
          include: {
            doctor: {
              include: {
                staff: { select: { firstName: true, lastName: true } },
                department: { select: { name: true } },
              },
            },
          },
        },
      },
    });
    if (!rx) throw new NotFoundException('Prescription not found');

    let usedBreakGlass = false;
    if (this.isDoctorOnly(actor)) {
      const ownDocId = await this.getDoctorIdForUser(actor.id);
      usedBreakGlass = await assertDoctorRecordAccess(
        this.prisma,
        this.audit,
        actor,
        !!ownDocId && rx.consultation.doctorId === ownDocId,
        'prescription',
        prescriptionId,
      );
    }

    await this.audit.log({
      userId: actor.id,
      action: 'PHI_PRESCRIPTION_PDF',
      entityType: 'prescription',
      entityId: prescriptionId,
      metadata: { breakGlass: usedBreakGlass },
    });

    const buffer = await this.pdf.generatePrescriptionPdf(rx);
    return { buffer, filename: `RX-${rx.id.slice(0, 8).toUpperCase()}.pdf` };
  }
}
