import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { generateCode } from '../common/utils/code-generator';

@Injectable()
export class LaboratoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pdf: PdfService,
  ) {}

  async listCategories() {
    return this.prisma.labCategory.findMany({ orderBy: { name: 'asc' } });
  }

  async listTests() {
    return this.prisma.labTest.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      include: {
        category: true,
        parameters: { orderBy: { displayOrder: 'asc' } },
      },
    });
  }

  async createTest(
    input: {
      categoryId: string;
      code: string;
      name: string;
      sampleType: string;
      price: number;
      description?: string;
      parameters: Array<{ name: string; unit?: string; referenceRange?: string; normalMin?: number; normalMax?: number }>;
    },
    actorId: string,
  ) {
    const test = await this.prisma.labTest.create({
      data: {
        categoryId: input.categoryId,
        code: input.code.toUpperCase(),
        name: input.name,
        sampleType: input.sampleType,
        price: input.price,
        description: input.description || null,
        parameters: {
          create: input.parameters.map((p, idx) => ({
            name: p.name,
            unit: p.unit || null,
            referenceRange: p.referenceRange || null,
            normalMin: p.normalMin ?? null,
            normalMax: p.normalMax ?? null,
            displayOrder: idx + 1,
          })),
        },
      },
      include: { parameters: true, category: true },
    });

    await this.audit.log({
      userId: actorId,
      action: 'LAB_TEST_CREATED',
      entityType: 'lab_test',
      entityId: test.id,
    });
    return test;
  }

  async listOrders(status?: string) {
    return this.prisma.labOrder.findMany({
      where: status ? { status } : {},
      orderBy: { orderedAt: 'desc' },
      take: 100,
      include: {
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, gender: true, ageYears: true } },
        samples: true,
        items: {
          include: {
            labTest: { include: { parameters: { orderBy: { displayOrder: 'asc' } } } },
            results: {
              orderBy: { version: 'desc' },
              include: {
                parameters: { include: { labTestParameter: true } },
                verifications: true,
              },
            },
          },
        },
      },
    });
  }

  async createOrder(
    input: { patientId: string; encounterId?: string; priority?: string; clinicalNote?: string; testIds: string[] },
    actorId: string,
    ipAddress?: string,
  ) {
    const tests = await this.prisma.labTest.findMany({ where: { id: { in: input.testIds } } });
    if (tests.length === 0) throw new BadRequestException('Select at least one valid lab test');

    const order = await this.prisma.labOrder.create({
      data: {
        orderNumber: generateCode('LAB'),
        patientId: input.patientId,
        encounterId: input.encounterId || null,
        orderedById: actorId,
        priority: input.priority || 'ROUTINE',
        status: 'ORDERED',
        clinicalNote: input.clinicalNote || null,
        items: {
          create: tests.map((t) => ({
            labTestId: t.id,
            price: t.price,
            status: 'PENDING',
          })),
        },
      },
      include: { items: { include: { labTest: true } }, patient: true },
    });

    await this.audit.log({
      userId: actorId,
      action: 'LAB_ORDER_CREATED',
      entityType: 'lab_order',
      entityId: order.id,
      ipAddress,
    });
    return order;
  }

  async collectSample(labOrderId: string, sampleType: string, actorId: string, ipAddress?: string) {
    const order = await this.prisma.labOrder.findUnique({ where: { id: labOrderId } });
    if (!order) throw new NotFoundException('Lab order not found');

    const sample = await this.prisma.$transaction(async (tx) => {
      const s = await tx.labSample.create({
        data: {
          labOrderId,
          sampleCode: generateCode('SMP'),
          sampleType,
          collectedById: actorId,
          status: 'COLLECTED',
        },
      });
      await tx.labOrder.update({
        where: { id: labOrderId },
        data: { status: 'SAMPLE_COLLECTED' },
      });
      return s;
    });

    await this.audit.log({
      userId: actorId,
      action: 'LAB_SAMPLE_COLLECTED',
      entityType: 'lab_sample',
      entityId: sample.id,
      ipAddress,
    });
    return sample;
  }

  async updateSampleStatus(sampleId: string, status: string, rejectionReason: string | undefined, actorId: string) {
    const sample = await this.prisma.labSample.update({
      where: { id: sampleId },
      data: { status, rejectionReason: rejectionReason || null },
    });
    await this.audit.log({
      userId: actorId,
      action: `LAB_SAMPLE_${status}`,
      entityType: 'lab_sample',
      entityId: sampleId,
    });
    return sample;
  }

  async enterResults(
    input: {
      labOrderItemId: string;
      submit: boolean;
      technicianNotes?: string;
      parameters: Array<{ labTestParameterId: string; value: string }>;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const item = await this.prisma.labOrderItem.findUnique({
      where: { id: input.labOrderItemId },
      include: {
        labTest: { include: { parameters: true } },
        results: { orderBy: { version: 'desc' }, take: 1 },
      },
    });
    if (!item) throw new NotFoundException('Lab order item not found');

    const latest = item.results[0];
    if (latest && latest.status === 'VERIFIED') {
      throw new BadRequestException('Finalized verified results cannot be overwritten');
    }

    const paramMap = new Map(item.labTest.parameters.map((p) => [p.id, p]));

    const result = await this.prisma.$transaction(async (tx) => {
      const res = await tx.labResult.create({
        data: {
          labOrderItemId: item.id,
          enteredById: actorId,
          status: input.submit ? 'SUBMITTED' : 'DRAFT',
          technicianNotes: input.technicianNotes || null,
          version: (latest?.version ?? 0) + 1,
          submittedAt: input.submit ? new Date() : null,
          parameters: {
            create: input.parameters.map((p) => {
              const def = paramMap.get(p.labTestParameterId);
              let flag = 'NORMAL';
              const numVal = Number(p.value);
              if (!Number.isNaN(numVal) && def) {
                if (def.normalMin !== null && numVal < Number(def.normalMin)) flag = 'LOW';
                if (def.normalMax !== null && numVal > Number(def.normalMax)) flag = 'HIGH';
              }
              return {
                labTestParameterId: p.labTestParameterId,
                value: p.value,
                unit: def?.unit ?? null,
                referenceRange: def?.referenceRange ?? null,
                abnormalFlag: flag,
              };
            }),
          },
        },
        include: { parameters: { include: { labTestParameter: true } } },
      });

      await tx.labOrderItem.update({
        where: { id: item.id },
        data: { status: input.submit ? 'SUBMITTED' : 'IN_PROGRESS' },
      });

      await tx.labOrder.update({
        where: { id: item.labOrderId },
        data: { status: 'IN_PROGRESS' },
      });

      return res;
    });

    await this.audit.log({
      userId: actorId,
      action: input.submit ? 'LAB_RESULT_SUBMITTED' : 'LAB_RESULT_DRAFTED',
      entityType: 'lab_result',
      entityId: result.id,
      ipAddress,
    });

    return result;
  }

  async verifyResult(
    labResultId: string,
    decision: 'APPROVED' | 'REJECTED',
    comments: string | undefined,
    actorId: string,
    ipAddress?: string,
  ) {
    const res = await this.prisma.labResult.findUnique({
      where: { id: labResultId },
      include: { labOrderItem: true },
    });
    if (!res) throw new NotFoundException('Lab result not found');

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.labVerification.create({
        data: {
          labResultId,
          verifiedById: actorId,
          decision,
          comments: comments || null,
        },
      });

      const nextStatus = decision === 'APPROVED' ? 'VERIFIED' : 'DRAFT';
      const upd = await tx.labResult.update({
        where: { id: labResultId },
        data: { status: nextStatus },
      });

      await tx.labOrderItem.update({
        where: { id: res.labOrderItemId },
        data: { status: decision === 'APPROVED' ? 'VERIFIED' : 'IN_PROGRESS' },
      });

      const siblingItems = await tx.labOrderItem.findMany({
        where: { labOrderId: res.labOrderItem.labOrderId },
      });
      const allVerified = siblingItems.every((i) => i.status === 'VERIFIED');
      if (allVerified) {
        await tx.labOrder.update({
          where: { id: res.labOrderItem.labOrderId },
          data: { status: 'COMPLETED' },
        });
      }

      return upd;
    });

    await this.audit.log({
      userId: actorId,
      action: `LAB_RESULT_${decision}`,
      entityType: 'lab_result',
      entityId: labResultId,
      ipAddress,
    });

    return updated;
  }

  async getOrderReportPdf(orderId: string): Promise<{ buffer: Buffer; filename: string }> {
    const order = await this.prisma.labOrder.findUnique({
      where: { id: orderId },
      include: {
        patient: true,
        items: {
          include: {
            labTest: true,
            results: {
              orderBy: { version: 'desc' },
              take: 1,
              include: {
                parameters: { include: { labTestParameter: true } },
                verifications: { orderBy: { verifiedAt: 'desc' }, take: 1 },
              },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Lab order not found');

    const buffer = await this.pdf.generateLabReportPdf(order);
    return { buffer, filename: `${order.orderNumber}_report.pdf` };
  }
}
