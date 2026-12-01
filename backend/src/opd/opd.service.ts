import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { generateCode } from '../common/utils/code-generator';

@Injectable()
export class OpdService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getQueue() {
    return this.prisma.encounter.findMany({
      where: { type: 'OPD', status: 'OPEN' },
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

  async listConsultations() {
    return this.prisma.consultation.findMany({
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
      diagnosis?: string;
      treatmentPlan?: string;
      followUpDate?: string;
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
    actorId: string,
    ipAddress?: string,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      const consultation = await tx.consultation.create({
        data: {
          encounterId: input.encounterId,
          patientId: input.patientId,
          doctorId: input.doctorId,
          chiefComplaint: input.chiefComplaint,
          observations: input.observations || null,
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
              orderedById: actorId,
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
        data: { status: 'COMPLETED', closedAt: new Date() },
      });

      return consultation;
    });

    await this.audit.log({
      userId: actorId,
      action: 'CONSULTATION_CREATED',
      entityType: 'consultation',
      entityId: result.id,
      ipAddress,
    });

    return result;
  }
}
