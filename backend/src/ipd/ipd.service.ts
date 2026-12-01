import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { generateCode } from '../common/utils/code-generator';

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

  async createBed(input: { wardId: string; bedNumber: string }) {
    return this.prisma.bed.create({ data: { wardId: input.wardId, bedNumber: input.bedNumber, status: 'AVAILABLE' } });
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

    const existingNotes = Array.isArray(adm.clinicalNotes) ? (adm.clinicalNotes as Array<Record<string, unknown>>) : [];
    const updatedNotes = [
      ...existingNotes,
      { noteType, content, author: actorName, timestamp: new Date().toISOString() },
    ];

    return this.prisma.admission.update({
      where: { id: admissionId },
      data: { clinicalNotes: updatedNotes as Prisma.InputJsonValue },
    });
  }

  async transferBed(admissionId: string, newBedId: string, actorId: string, ipAddress?: string) {
    await this.prisma.$transaction(async (tx) => {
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

  async discharge(admissionId: string, dischargeSummary: string, actorId: string, ipAddress?: string) {
    const adm = await this.prisma.admission.findUnique({ where: { id: admissionId } });
    if (!adm) throw new NotFoundException('Admission not found');
    if (adm.status === 'DISCHARGED') throw new BadRequestException('Patient already discharged');

    const updated = await this.prisma.$transaction(async (tx) => {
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

      await tx.encounter.update({
        where: { id: adm.encounterId },
        data: { status: 'CLOSED', closedAt: new Date() },
      });

      return tx.admission.update({
        where: { id: admissionId },
        data: {
          status: 'DISCHARGED',
          dischargedAt: new Date(),
          dischargeSummary,
        },
      });
    });

    await this.audit.log({
      userId: actorId,
      action: 'IPD_DISCHARGED',
      entityType: 'admission',
      entityId: admissionId,
      ipAddress,
    });

    return updated;
  }

  async getDischargeSummaryPdf(admissionId: string): Promise<{ buffer: Buffer; filename: string }> {
    const adm = await this.prisma.admission.findUnique({
      where: { id: admissionId },
      include: {
        patient: true,
        attendingDoc: { include: { staff: true } },
      },
    });
    if (!adm) throw new NotFoundException('Admission not found');
    const buffer = await this.pdf.generateDischargeSummaryPdf(adm);
    return { buffer, filename: `${adm.admissionNumber}_discharge_summary.pdf` };
  }
}
