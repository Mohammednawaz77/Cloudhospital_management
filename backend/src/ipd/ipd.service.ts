import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { generateCode } from '../common/utils/code-generator';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import {
  assertDoctorRecordAccess,
  getDoctorIdForUser,
} from '../common/utils/doctor-access';

@Injectable()
export class IpdService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pdf: PdfService,
  ) {}

  async listWards() {
    return this.prisma.ward.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      include: {
        beds: {
          where: { isActive: true },
          orderBy: { bedNumber: 'asc' },
          include: {
            allocations: {
              where: { isCurrent: true },
              include: {
                admission: {
                  include: {
                    patient: { select: { id: true, patientCode: true, firstName: true, lastName: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
  }

  async createWard(input: { code: string; name: string; wardType: string; floor?: string; dailyRate: number }) {
    return this.prisma.ward.create({ data: input });
  }

  async createBed(input: { wardId: string; bedNumber: string; roomNumber?: string; bedCategory?: string }) {
    return this.prisma.bed.create({
      data: {
        wardId: input.wardId,
        bedNumber: input.bedNumber,
        roomNumber: input.roomNumber || null,
        bedCategory: input.bedCategory || null,
        status: 'AVAILABLE',
      },
    });
  }

  async updateBedStatus(bedId: string, status: 'AVAILABLE' | 'RESERVED' | 'MAINTENANCE', actorId: string) {
    const bed = await this.prisma.bed.findUnique({ where: { id: bedId } });
    if (!bed) throw new NotFoundException('Bed not found');
    if (bed.status === 'OCCUPIED') {
      throw new ConflictException('Cannot change status of an occupied bed');
    }
    const updated = await this.prisma.bed.update({
      where: { id: bedId },
      data: { status },
    });
    await this.audit.log({
      userId: actorId,
      action: `BED_STATUS_${status}`,
      entityType: 'bed',
      entityId: bedId,
    });
    return updated;
  }

  async getAdmissionDetails(admissionId: string) {
    const adm = await this.prisma.admission.findUnique({
      where: { id: admissionId },
      include: {
        patient: true,
        attendingDoc: { include: { staff: true, department: true } },
        bedAllocations: {
          orderBy: { allocatedAt: 'desc' },
          include: { bed: { include: { ward: true } } },
        },
        vitalRecords: { orderBy: { recordedAt: 'desc' }, take: 30 },
        nursingNotes: { orderBy: { recordedAt: 'desc' }, take: 30 },
        marRecords: { orderBy: { administeredAt: 'desc' }, take: 30 },
      },
    });
    if (!adm) throw new NotFoundException('Admission not found');
    return adm;
  }

  async listAdmissions(status?: string) {
    return this.prisma.admission.findMany({
      where: status ? { status } : {},
      orderBy: { admittedAt: 'desc' },
      take: 100,
      include: {
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, phone: true } },
        attendingDoc: { include: { staff: { select: { firstName: true, lastName: true } } } },
        bedAllocations: {
          where: { isCurrent: true },
          include: { bed: { include: { ward: true } } },
        },
      },
    });
  }

  async admitPatient(
    input: { patientId: string; attendingDocId: string; bedId: string; admissionReason: string },
    actorId: string,
    ipAddress?: string,
  ) {
    const admission = await this.prisma.$transaction(async (tx) => {
      const bed = await tx.bed.findUnique({ where: { id: input.bedId } });
      if (!bed || bed.status !== 'AVAILABLE') {
        throw new ConflictException('Selected bed is not available');
      }
      const activeAlloc = await tx.bedAllocation.findFirst({
        where: { bedId: input.bedId, isCurrent: true },
      });
      if (activeAlloc) {
        throw new ConflictException('Selected bed already has an active allocation');
      }

      const encounter = await tx.encounter.create({
        data: {
          encounterCode: generateCode('IPD'),
          patientId: input.patientId,
          type: 'IPD',
          status: 'OPEN',
        },
      });

      const adm = await tx.admission.create({
        data: {
          admissionNumber: generateCode('ADM'),
          patientId: input.patientId,
          encounterId: encounter.id,
          attendingDocId: input.attendingDocId,
          status: 'ADMITTED',
          admissionReason: input.admissionReason,
          clinicalNotes: [],
        },
      });

      await tx.bedAllocation.create({
        data: { admissionId: adm.id, bedId: input.bedId, isCurrent: true },
      });

      await tx.bed.update({
        where: { id: input.bedId },
        data: { status: 'OCCUPIED' },
      });

      return adm;
    });

    await this.audit.log({
      userId: actorId,
      action: 'IPD_ADMISSION_CREATED',
      entityType: 'admission',
      entityId: admission.id,
      ipAddress,
    });

    return admission;
  }

  async addNote(admissionId: string, noteType: string, content: string, actorName: string) {
    const adm = await this.prisma.admission.findUnique({ where: { id: admissionId } });
    if (!adm) throw new NotFoundException('Admission not found');
    if (adm.status !== 'ADMITTED') throw new BadRequestException('Patient already discharged');

    const existingNotes = Array.isArray(adm.clinicalNotes) ? (adm.clinicalNotes as Array<Record<string, unknown>>) : [];
    const updatedNotes = [
      ...existingNotes,
      { noteType, content, author: actorName, timestamp: new Date().toISOString() },
    ];

    return this.prisma.admission.update({
      where: { id: admissionId },
      data: { clinicalNotes: updatedNotes as Prisma.InputJsonValue, version: { increment: 1 } },
    });
  }

  async recordVitals(
    admissionId: string,
    input: { temperature?: string; bloodPressure?: string; pulseRate?: number; respRate?: number; spo2?: number; notes?: string },
    actorId: string,
  ) {
    const adm = await this.prisma.admission.findUnique({ where: { id: admissionId } });
    if (!adm || adm.status !== 'ADMITTED') throw new BadRequestException('Active admission not found');
    return this.prisma.vitalRecord.create({
      data: {
        admissionId,
        recordedById: actorId,
        temperature: input.temperature || null,
        bloodPressure: input.bloodPressure || null,
        pulseRate: input.pulseRate ?? null,
        respRate: input.respRate ?? null,
        spo2: input.spo2 ?? null,
        notes: input.notes || null,
      },
    });
  }

  async addNursingNote(admissionId: string, input: { shift?: string; note: string }, actorId: string) {
    const adm = await this.prisma.admission.findUnique({ where: { id: admissionId } });
    if (!adm || adm.status !== 'ADMITTED') throw new BadRequestException('Active admission not found');
    return this.prisma.nursingNote.create({
      data: {
        admissionId,
        recordedById: actorId,
        shift: input.shift || null,
        note: input.note,
      },
    });
  }

  async recordMedicationAdministration(
    admissionId: string,
    input: { medicineName: string; dosage: string; route?: string; notes?: string },
    actorId: string,
  ) {
    const adm = await this.prisma.admission.findUnique({ where: { id: admissionId } });
    if (!adm || adm.status !== 'ADMITTED') throw new BadRequestException('Active admission not found');
    return this.prisma.medicationAdministration.create({
      data: {
        admissionId,
        administeredBy: actorId,
        medicineName: input.medicineName,
        dosage: input.dosage,
        route: input.route || null,
        notes: input.notes || null,
      },
    });
  }

  async transferBed(admissionId: string, newBedId: string, actorId: string, ipAddress?: string) {
    await this.prisma.$transaction(async (tx) => {
      const adm = await tx.admission.findUnique({ where: { id: admissionId } });
      if (!adm || adm.status !== 'ADMITTED') {
        throw new BadRequestException('Only active admitted patients can be transferred');
      }
      const targetBed = await tx.bed.findUnique({ where: { id: newBedId } });
      if (!targetBed || targetBed.status !== 'AVAILABLE') {
        throw new ConflictException('Target bed is not available');
      }

      const currentAlloc = await tx.bedAllocation.findFirst({
        where: { admissionId, isCurrent: true },
      });
      if (currentAlloc) {
        await tx.bedAllocation.update({
          where: { id: currentAlloc.id },
          data: { isCurrent: false, releasedAt: new Date() },
        });
        await tx.bed.update({
          where: { id: currentAlloc.bedId },
          data: { status: 'AVAILABLE' },
        });
      }

      await tx.bedAllocation.create({
        data: { admissionId, bedId: newBedId, isCurrent: true },
      });
      await tx.bed.update({
        where: { id: newBedId },
        data: { status: 'OCCUPIED' },
      });
    });

    await this.audit.log({
      userId: actorId,
      action: 'IPD_BED_TRANSFERRED',
      entityType: 'admission',
      entityId: admissionId,
      metadata: { newBedId },
      ipAddress,
    });

    return { ok: true };
  }

  async discharge(admissionId: string, dischargeSummary: string, actor: AuthenticatedUser, ipAddress?: string, expectedVersion?: number) {
    const canFinalizeDischarge = actor.roles.some((r) =>
      ['DOCTOR', 'SUPER_ADMIN', 'HOSPITAL_MANAGER'].includes(r),
    );
    if (!canFinalizeDischarge) {
      throw new ForbiddenException('Only authorized doctors or administrators can finalize discharge');
    }

    const adm = await this.prisma.admission.findUnique({ where: { id: admissionId } });
    if (!adm) throw new NotFoundException('Admission not found');
    if (expectedVersion !== undefined && adm.version !== expectedVersion) {
      throw new ConflictException('Admission was modified by another user. Please reload and try again.');
    }
    if (adm.status === 'DISCHARGED') throw new BadRequestException('Patient already discharged');

    const now = new Date();
    const daysStayed = Math.max(1, Math.ceil((now.getTime() - adm.admittedAt.getTime()) / 86400000));

    const updated = await this.prisma.$transaction(async (tx) => {
      const currentAlloc = await tx.bedAllocation.findFirst({
        where: { admissionId, isCurrent: true },
        include: { bed: { include: { ward: true } } },
      });
      if (currentAlloc) {
        await tx.bedAllocation.update({
          where: { id: currentAlloc.id },
          data: { isCurrent: false, releasedAt: now },
        });
        await tx.bed.update({
          where: { id: currentAlloc.bedId },
          data: { status: 'AVAILABLE' },
        });

        const dailyRate = Number(currentAlloc.bed.ward.dailyRate);
        if (dailyRate > 0) {
          const totalAmount = daysStayed * dailyRate;
          await tx.invoice.create({
            data: {
              invoiceNumber: generateCode('INV'),
              patientId: adm.patientId,
              encounterId: adm.encounterId,
              invoiceType: 'IPD',
              subtotal: totalAmount,
              discount: 0,
              taxAmount: 0,
              totalAmount,
              paidAmount: 0,
              status: 'ISSUED',
              issuedById: actor.id,
              items: {
                create: [
                  {
                    description: `IPD Ward Charges (${currentAlloc.bed.ward.name} - ${daysStayed} day(s))`,
                    itemType: 'WARD_BED',
                    quantity: daysStayed,
                    unitPrice: dailyRate,
                    lineTotal: totalAmount,
                  },
                ],
              },
            },
          });
        }
      }

      await tx.encounter.update({
        where: { id: adm.encounterId },
        data: { status: 'CLOSED', closedAt: now, version: { increment: 1 } },
      });

      return tx.admission.update({
        where: { id: admissionId },
        data: {
          status: 'DISCHARGED',
          dischargedAt: now,
          dischargeSummary,
          version: { increment: 1 },
        },
      });
    });

    await this.audit.log({
      userId: actor.id,
      action: 'IPD_DISCHARGED',
      entityType: 'admission',
      entityId: admissionId,
      ipAddress,
    });

    return updated;
  }

  private async assertAdmissionAccess(
    adm: { id: string; attendingDocId: string },
    actor?: AuthenticatedUser,
    action = 'PDF_ADMISSION_VIEW',
  ): Promise<void> {
    if (!actor) return;
    const ownDocId = await getDoctorIdForUser(this.prisma, actor.id);
    const usedBreakGlass = await assertDoctorRecordAccess(
      this.prisma,
      this.audit,
      actor,
      !!ownDocId && adm.attendingDocId === ownDocId,
      'admission',
      adm.id,
    );
    await this.audit.log({
      userId: actor.id,
      action,
      entityType: 'admission',
      entityId: adm.id,
      metadata: { breakGlass: usedBreakGlass },
    });
  }

  async getAdmissionPdf(admissionId: string, actor?: AuthenticatedUser): Promise<{ buffer: Buffer; filename: string }> {
    const adm = await this.prisma.admission.findUnique({
      where: { id: admissionId },
      include: {
        patient: true,
        attendingDoc: { include: { staff: true } },
        bedAllocations: {
          orderBy: { allocatedAt: 'desc' },
          take: 1,
          include: { bed: { include: { ward: true } } },
        },
      },
    });
    if (!adm) throw new NotFoundException('Admission not found');
    await this.assertAdmissionAccess(adm, actor, 'PDF_ADMISSION_VIEW');
    const buffer = await this.pdf.generateAdmissionPdf(adm);
    return { buffer, filename: `${adm.admissionNumber}_admission.pdf` };
  }

  async getDischargeSummaryPdf(admissionId: string, actor?: AuthenticatedUser): Promise<{ buffer: Buffer; filename: string }> {
    const adm = await this.prisma.admission.findUnique({
      where: { id: admissionId },
      include: {
        patient: true,
        attendingDoc: { include: { staff: true } },
      },
    });
    if (!adm) throw new NotFoundException('Admission not found');
    await this.assertAdmissionAccess(adm, actor, 'PDF_DISCHARGE_SUMMARY_VIEW');
    const buffer = await this.pdf.generateDischargeSummaryPdf(adm);
    return { buffer, filename: `${adm.admissionNumber}_discharge_summary.pdf` };
  }
}
