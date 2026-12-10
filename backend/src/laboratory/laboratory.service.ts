import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { generateCode, nextCode } from '../common/utils/code-generator';
import { istDayBounds } from '../common/utils/hospital-date';
import { assertDoctorRecordAccess } from '../common/utils/doctor-access';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';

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

  async createCategory(input: { code: string; name: string; description?: string }) {
    return this.prisma.labCategory.create({
      data: {
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        description: input.description || null,
      },
    });
  }

  async updateCategory(id: string, input: { name?: string; description?: string }) {
    return this.prisma.labCategory.update({
      where: { id },
      data: { name: input.name?.trim(), description: input.description },
    });
  }

  async updateTest(
    id: string,
    input: { name?: string; price?: number; sampleType?: string; isActive?: boolean },
    actorId?: string,
  ) {
    const before = await this.prisma.labTest.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Lab test not found');
    const updated = await this.prisma.labTest.update({
      where: { id },
      data: {
        name: input.name,
        price: input.price,
        sampleType: input.sampleType,
        isActive: input.isActive,
      },
    });
    if (actorId && input.price !== undefined && input.price !== Number(before.price)) {
      await this.audit.log({
        userId: actorId,
        action: 'LAB_TEST_PRICE_CHANGED',
        entityType: 'lab_test',
        entityId: id,
        metadata: { oldPrice: Number(before.price), newPrice: input.price },
      });
    }
    return updated;
  }

  async listTests(search?: string) {
    const where: Prisma.LabTestWhereInput = { isActive: true };
    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { code: { contains: q, mode: 'insensitive' } },
      ];
    }
    return this.prisma.labTest.findMany({
      where,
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

  async listOrders(
    status?: string,
    actor?: AuthenticatedUser,
    opts?: { take?: number; skip?: number },
  ) {
    const where: Prisma.LabOrderWhereInput = status ? { status } : {};
    if (
      actor &&
      actor.roles.includes('DOCTOR') &&
      !actor.roles.includes('SUPER_ADMIN') &&
      !actor.roles.includes('LAB_ADMIN') &&
      !actor.roles.includes('LAB_TECHNICIAN')
    ) {
      where.orderedById = actor.id;
    }

    const take = Math.min(Math.max(opts?.take ?? 50, 1), 100);

    // Lightweight summary: no samples, no parameters, no results.
    return this.prisma.labOrder.findMany({
      where,
      orderBy: { orderedAt: 'desc' },
      take,
      skip: opts?.skip ?? 0,
      select: {
        id: true,
        orderNumber: true,
        status: true,
        orderedAt: true,
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true } },
        items: {
          select: { id: true, status: true, labTest: { select: { name: true, code: true } } },
        },
      },
    });
  }

  async listOrderCounts(actor?: AuthenticatedUser) {
    const where: Prisma.LabOrderWhereInput = {};
    if (
      actor &&
      actor.roles.includes('DOCTOR') &&
      !actor.roles.includes('SUPER_ADMIN') &&
      !actor.roles.includes('LAB_ADMIN') &&
      !actor.roles.includes('LAB_TECHNICIAN')
    ) {
      where.orderedById = actor.id;
    }
    const grouped = await this.prisma.labOrder.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
    });
    const counts: Record<string, number> = {};
    for (const g of grouped) counts[g.status] = g._count._all;
    return counts;
  }

  async getOrderDetail(id: string, actor?: AuthenticatedUser) {
    const order = await this.prisma.labOrder.findUnique({
      where: { id },
      include: {
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, gender: true, ageYears: true } },
        samples: true,
        items: {
          include: {
            labTest: { include: { parameters: { orderBy: { displayOrder: 'asc' } } } },
            results: {
              orderBy: { version: 'desc' },
              include: { parameters: { include: { labTestParameter: true } }, verifications: true },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Lab order not found');
    let usedBreakGlass = false;
    if (
      actor &&
      actor.roles.includes('DOCTOR') &&
      !actor.roles.includes('SUPER_ADMIN') &&
      !actor.roles.includes('LAB_ADMIN') &&
      !actor.roles.includes('LAB_TECHNICIAN')
    ) {
      usedBreakGlass = await assertDoctorRecordAccess(
        this.prisma,
        this.audit,
        actor,
        order.orderedById === actor.id,
        'lab_order',
        id,
      );
    }
    if (actor) {
      await this.audit.log({
        userId: actor.id,
        action: 'PHI_LAB_ORDER_VIEW',
        entityType: 'lab_order',
        entityId: id,
        metadata: { breakGlass: usedBreakGlass },
      });
    }
    return order;
  }

  async getWorklist(
    actor?: AuthenticatedUser,
    opts?: { take?: number; skip?: number },
  ) {
    const [orders, counts] = await Promise.all([
      this.listOrders(undefined, actor, opts),
      this.listOrderCounts(actor),
    ]);
    return { orders, counts };
  }

  async getFinanceSummary(from?: string, to?: string) {
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;
    const { start: todayStart, end: todayEnd } = istDayBounds();
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const invWhere: Prisma.InvoiceWhereInput = { invoiceType: 'LAB' };
    if (fromDate || toDate) {
      invWhere.issuedAt = {};
      if (fromDate) invWhere.issuedAt.gte = fromDate;
      if (toDate) invWhere.issuedAt.lte = toDate;
    }

    const [invoices, orderCounts, todayInvoices, monthInvoices] = await Promise.all([
      this.prisma.invoice.findMany({ where: invWhere, select: { totalAmount: true, paidAmount: true } }),
      this.prisma.labOrder.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.invoice.findMany({ where: { invoiceType: 'LAB', issuedAt: { gte: todayStart, lt: todayEnd } }, select: { totalAmount: true, paidAmount: true } }),
      this.prisma.invoice.findMany({ where: { invoiceType: 'LAB', issuedAt: { gte: monthStart } }, select: { totalAmount: true, paidAmount: true } }),
    ]);

    const sum = (rows: Array<{ totalAmount: unknown; paidAmount: unknown }>) =>
      rows.reduce(
        (acc, r) => {
          acc.billed += Number(r.totalAmount);
          acc.paid += Number(r.paidAmount);
          return acc;
        },
        { billed: 0, paid: 0 },
      );

    const totals = sum(invoices);
    const today = sum(todayInvoices);
    const month = sum(monthInvoices);
    const countOf = (s: string) => orderCounts.find((o) => o.status === s)?._count._all ?? 0;
    const totalOrders = orderCounts.reduce((s, o) => s + o._count._all, 0);
    const completed = countOf('COMPLETED') + countOf('VERIFIED');
    const pending = countOf('ORDERED') + countOf('SAMPLE_COLLECTED') + countOf('PROCESSING');

    return {
      range: { from: from ?? null, to: to ?? null },
      billed: totals.billed,
      paid: totals.paid,
      outstanding: Math.max(0, totals.billed - totals.paid),
      todayRevenue: today.paid,
      todayBilled: today.billed,
      monthRevenue: month.paid,
      monthBilled: month.billed,
      totalOrders,
      completedOrders: completed,
      pendingOrders: pending,
    };
  }

  async getPatientWiseReport(from?: string, to?: string) {
    const where: Prisma.LabOrderWhereInput = {};
    if (from || to) {
      where.orderedAt = {};
      if (from) where.orderedAt.gte = new Date(from);
      if (to) where.orderedAt.lte = new Date(to);
    }
    const orders = await this.prisma.labOrder.findMany({
      where,
      select: {
        patientId: true,
        patient: { select: { patientCode: true, firstName: true, lastName: true } },
        items: { select: { price: true } },
      },
    });
    const map = new Map<string, { patientId: string; patientCode: string; name: string; orders: number; tests: number; amount: number }>();
    for (const o of orders) {
      const agg = map.get(o.patientId) ?? {
        patientId: o.patientId,
        patientCode: o.patient.patientCode,
        name: `${o.patient.firstName} ${o.patient.lastName}`.trim(),
        orders: 0,
        tests: 0,
        amount: 0,
      };
      agg.orders += 1;
      agg.tests += o.items.length;
      agg.amount += o.items.reduce((s, i) => s + Number(i.price), 0);
      map.set(o.patientId, agg);
    }
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }

  async getPatientWiseCsv(from?: string, to?: string): Promise<string> {
    const rows = await this.getPatientWiseReport(from, to);
    const header = 'PatientID,PatientName,Orders,Tests,Amount';
    const body = rows.map((r) =>
      [r.patientCode, `"${r.name.replace(/"/g, '""')}"`, r.orders, r.tests, r.amount.toFixed(2)].join(','),
    );
    return [header, ...body].join('\n');
  }

  async getFinanceOrdersCsv(from?: string, to?: string): Promise<string> {
    const where: Prisma.LabOrderWhereInput = {};
    if (from || to) {
      where.orderedAt = {};
      if (from) where.orderedAt.gte = new Date(from);
      if (to) where.orderedAt.lte = new Date(to);
    }
    const orders = await this.prisma.labOrder.findMany({
      where,
      orderBy: { orderedAt: 'desc' },
      take: 1000,
      include: {
        patient: { select: { patientCode: true, firstName: true, lastName: true } },
        items: { include: { labTest: { select: { name: true, code: true } } } },
      },
    });
    const rows = ['OrderNumber,PatientID,PatientName,OrderDate,Status,TestsBilled,AmountBilled,VerificationStatus'];
    for (const o of orders) {
      const billed = o.items.reduce((s, i) => s + Number(i.price), 0);
      const verified = o.items.length > 0 && o.items.every((i) => i.status === 'VERIFIED');
      const tests = o.items.map((i) => `${i.labTest.name} (${i.labTest.code})`).join('; ');
      rows.push(
        [o.orderNumber, o.patient.patientCode, `${o.patient.firstName} ${o.patient.lastName}`, o.orderedAt.toISOString(), o.status, tests, billed.toFixed(2), verified ? 'VERIFIED' : 'PENDING'].join(','),
      );
    }
    return rows.join('\n');
  }

  async getFinanceTestWiseCsv(from?: string, to?: string): Promise<string> {
    const where: Prisma.LabOrderWhereInput = {};
    if (from || to) {
      where.orderedAt = {};
      if (from) where.orderedAt.gte = new Date(from);
      if (to) where.orderedAt.lte = new Date(to);
    }
    const items = await this.prisma.labOrderItem.findMany({
      where: { labOrder: where },
      include: { labTest: { select: { name: true, code: true } } },
    });
    const map = new Map<string, { code: string; count: number; revenue: number }>();
    for (const it of items) {
      const key = it.labTest.code;
      const cur = map.get(key) || { code: it.labTest.code, count: 0, revenue: 0 };
      cur.count += 1;
      cur.revenue += Number(it.price);
      map.set(key, cur);
    }
    const rows = ['TestCode,TestName,OrdersCount,Revenue'];
    for (const v of map.values()) rows.push([v.code, v.code, v.count, v.revenue.toFixed(2)].join(','));
    return rows.join('\n');
  }

  async getFinanceInvoicesCsv(from?: string, to?: string): Promise<string> {
    const where: Prisma.InvoiceWhereInput = { invoiceType: 'LAB' };
    if (from || to) {
      where.issuedAt = {};
      if (from) where.issuedAt.gte = new Date(from);
      if (to) where.issuedAt.lte = new Date(to);
    }
    const invoices = await this.prisma.invoice.findMany({
      where,
      orderBy: { issuedAt: 'desc' },
      take: 1000,
      include: { patient: { select: { patientCode: true, firstName: true, lastName: true } }, items: true },
    });
    const rows = ['InvoiceNumber,PatientID,PatientName,Date,AmountBilled,AmountPaid,Balance,Status'];
    for (const inv of invoices) {
      const billed = Number(inv.totalAmount);
      const paid = Number(inv.paidAmount);
      rows.push([inv.invoiceNumber, inv.patient.patientCode, `${inv.patient.firstName} ${inv.patient.lastName}`, inv.issuedAt.toISOString(), billed.toFixed(2), paid.toFixed(2), (billed - paid).toFixed(2), inv.status].join(','));
    }
    return rows.join('\n');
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
        orderNumber: await nextCode(this.prisma, 'LAB'),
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

  async cancelOrder(orderId: string, actorId: string, ipAddress?: string) {
    const order = await this.prisma.labOrder.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Lab order not found');
    if (!['ORDERED', 'SAMPLE_PENDING'].includes(order.status)) {
      throw new BadRequestException('Only uncollected orders can be cancelled');
    }

    const updated = await this.prisma.labOrder.update({
      where: { id: orderId },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });

    await this.audit.log({
      userId: actorId,
      action: 'LAB_ORDER_CANCELLED',
      entityType: 'lab_order',
      entityId: orderId,
      ipAddress,
    });
    void updated;
    return this.getOrderDetail(orderId);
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
        data: { status: 'SAMPLE_COLLECTED', version: { increment: 1 } },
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
    const sample = await this.prisma.$transaction(async (tx) => {
      const s = await tx.labSample.update({
        where: { id: sampleId },
        data: { status, rejectionReason: rejectionReason || null },
      });
      if (status === 'PROCESSING') {
        await tx.labOrder.update({
          where: { id: s.labOrderId },
          data: { status: 'PROCESSING', version: { increment: 1 } },
        });
      } else if (status === 'REJECTED') {
        await tx.labOrder.update({
          where: { id: s.labOrderId },
          data: { status: 'REJECTED', version: { increment: 1 } },
        });
      }
      return s;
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
          status: input.submit ? 'PENDING_VERIFICATION' : 'DRAFT',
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
        data: { status: input.submit ? 'PENDING_VERIFICATION' : 'RESULT_ENTERED' },
      });

      await tx.labOrder.update({
        where: { id: item.labOrderId },
        data: { status: input.submit ? 'PENDING_VERIFICATION' : 'PROCESSING', version: { increment: 1 } },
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
    actor: AuthenticatedUser,
    ipAddress?: string,
  ) {
    const res = await this.prisma.labResult.findUnique({
      where: { id: labResultId },
      include: { labOrderItem: true },
    });
    if (!res) throw new NotFoundException('Lab result not found');

    if (
      res.enteredById === actor.id &&
      !actor.roles.includes('SUPER_ADMIN') &&
      !actor.roles.includes('LAB_ADMIN')
    ) {
      throw new ForbiddenException('You cannot verify laboratory results that you entered');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.labVerification.create({
        data: {
          labResultId,
          verifiedById: actor.id,
          decision,
          comments: comments || null,
        },
      });

      const nextStatus = decision === 'APPROVED' ? 'VERIFIED' : 'REJECTED';
      const upd = await tx.labResult.update({
        where: { id: labResultId },
        data: { status: nextStatus },
      });

      await tx.labOrderItem.update({
        where: { id: res.labOrderItemId },
        data: { status: decision === 'APPROVED' ? 'VERIFIED' : 'REJECTED' },
      });

      const siblingItems = await tx.labOrderItem.findMany({
        where: { labOrderId: res.labOrderItem.labOrderId },
      });
      const allVerified = siblingItems.every((i) => i.status === 'VERIFIED');
      await tx.labOrder.update({
        where: { id: res.labOrderItem.labOrderId },
        data: {
          status: allVerified
            ? 'VERIFIED'
            : decision === 'REJECTED'
              ? 'REJECTED'
              : 'PENDING_VERIFICATION',
          version: { increment: 1 },
        },
      });

      return upd;
    });

    await this.audit.log({
      userId: actor.id,
      action: `LAB_RESULT_${decision}`,
      entityType: 'lab_result',
      entityId: labResultId,
      metadata: comments ? { comments } : undefined,
      ipAddress,
    });

    return updated;
  }

  async enterOrderResults(
    input: {
      orderId: string;
      submit?: boolean;
      verify?: boolean;
      items: Array<{
        labOrderItemId: string;
        technicianNotes?: string;
        parameters: Array<{ labTestParameterId: string; value: string }>;
      }>;
    },
    actor: AuthenticatedUser,
    ipAddress?: string,
  ) {
    if (!input.items.length) throw new BadRequestException('No results provided');

    const canVerify =
      actor.roles.includes('SUPER_ADMIN') ||
      actor.roles.includes('LAB_ADMIN') ||
      (actor as any).permissions?.includes?.('lab:result_verify');
    if (input.verify && !canVerify) {
      throw new ForbiddenException('You are not authorized to verify results');
    }

    const order = await this.prisma.labOrder.findUnique({
      where: { id: input.orderId },
      include: {
        items: {
          include: {
            labTest: { include: { parameters: true } },
            results: { orderBy: { version: 'desc' }, take: 1 },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Lab order not found');
    if (order.status === 'CANCELLED') throw new BadRequestException('Cancelled orders cannot accept results');
    if (order.status === 'VERIFIED') throw new BadRequestException('Verified orders are finalized');

    const itemMap = new Map(order.items.map((i) => [i.id, i]));
    const verify = Boolean(input.verify);
    const submit = verify || Boolean(input.submit);

    await this.prisma.$transaction(async (tx) => {
      for (const entry of input.items) {
        const item = itemMap.get(entry.labOrderItemId);
        if (!item) throw new BadRequestException('Order item does not belong to this order');

        const latest = item.results[0];
        if (latest && latest.status === 'VERIFIED') {
          throw new BadRequestException('Finalized verified results cannot be overwritten');
        }

        const paramMap = new Map(item.labTest.parameters.map((p) => [p.id, p]));

        const res = await tx.labResult.create({
          data: {
            labOrderItemId: item.id,
            enteredById: actor.id,
            status: verify ? 'VERIFIED' : submit ? 'PENDING_VERIFICATION' : 'DRAFT',
            technicianNotes: entry.technicianNotes || null,
            version: (latest?.version ?? 0) + 1,
            submittedAt: submit ? new Date() : null,
            parameters: {
              create: entry.parameters.map((p) => {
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
        });

        if (verify) {
          await tx.labVerification.create({
            data: { labResultId: res.id, verifiedById: actor.id, decision: 'APPROVED', comments: 'Verified on save' },
          });
        }

        await tx.labOrderItem.update({
          where: { id: item.id },
          data: { status: verify ? 'VERIFIED' : submit ? 'PENDING_VERIFICATION' : 'RESULT_ENTERED' },
        });
      }

      // Recompute order status from all items
      const items = await tx.labOrderItem.findMany({ where: { labOrderId: order.id } });
      let orderStatus = 'PROCESSING';
      if (items.every((i) => i.status === 'VERIFIED')) orderStatus = 'VERIFIED';
      else if (items.some((i) => i.status === 'REJECTED')) orderStatus = 'REJECTED';
      else if (items.some((i) => i.status === 'PENDING_VERIFICATION')) orderStatus = 'PENDING_VERIFICATION';

      await tx.labOrder.update({ where: { id: order.id }, data: { status: orderStatus, version: { increment: 1 } } });
    });

    await this.audit.log({
      userId: actor.id,
      action: verify ? 'LAB_RESULT_VERIFIED_ON_SAVE' : submit ? 'LAB_RESULT_SUBMITTED' : 'LAB_RESULT_DRAFTED',
      entityType: 'lab_order',
      entityId: order.id,
      ipAddress,
    });

    return this.getOrderDetail(order.id);
  }

  async verifyOrder(
    orderId: string,
    decision: 'APPROVED' | 'REJECTED',
    comments: string | undefined,
    actor: AuthenticatedUser,
    ipAddress?: string,
    expectedVersion?: number,
  ) {
    const order = await this.prisma.labOrder.findUnique({
      where: { id: orderId },
      include: {
        items: { include: { results: { orderBy: { version: 'desc' }, take: 1 } } },
      },
    });
    if (!order) throw new NotFoundException('Lab order not found');
    if (expectedVersion !== undefined && order.version !== expectedVersion) {
      throw new ConflictException('Lab order was modified by another user. Please reload and try again.');
    }
    if (order.status === 'VERIFIED') throw new BadRequestException('Order already verified');

    const pending = order.items.filter(
      (i) => i.results[0] && ['PENDING_VERIFICATION', 'SUBMITTED'].includes(i.results[0].status),
    );
    if (pending.length === 0) throw new BadRequestException('No results pending verification');

    await this.prisma.$transaction(async (tx) => {
      for (const item of pending) {
        const res = item.results[0];
        if (res.enteredById === actor.id && !actor.roles.includes('SUPER_ADMIN') && !actor.roles.includes('LAB_ADMIN')) {
          throw new ForbiddenException('You cannot verify results that you entered');
        }
        await tx.labVerification.create({
          data: { labResultId: res.id, verifiedById: actor.id, decision, comments: comments || null },
        });
        await tx.labResult.update({
          where: { id: res.id },
          data: { status: decision === 'APPROVED' ? 'VERIFIED' : 'REJECTED' },
        });
        await tx.labOrderItem.update({
          where: { id: item.id },
          data: { status: decision === 'APPROVED' ? 'VERIFIED' : 'REJECTED' },
        });
      }

      const items = await tx.labOrderItem.findMany({ where: { labOrderId: order.id } });
      let orderStatus = 'PENDING_VERIFICATION';
      if (items.every((i) => i.status === 'VERIFIED')) orderStatus = 'VERIFIED';
      else if (items.some((i) => i.status === 'REJECTED')) orderStatus = 'REJECTED';
      await tx.labOrder.update({ where: { id: order.id }, data: { status: orderStatus, version: { increment: 1 } } });
    });

    await this.audit.log({
      userId: actor.id,
      action: `LAB_ORDER_${decision}`,
      entityType: 'lab_order',
      entityId: order.id,
      metadata: comments ? { comments } : undefined,
      ipAddress,
    });

    return this.getOrderDetail(order.id);
  }

  async getOrderReportPdf(
    orderId: string,
    actor?: AuthenticatedUser,
  ): Promise<{ buffer: Buffer; filename: string }> {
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

    const isDoctorOnly =
      actor &&
      actor.roles.includes('DOCTOR') &&
      !actor.roles.includes('SUPER_ADMIN') &&
      !actor.roles.includes('LAB_ADMIN');
    let usedBreakGlass = false;
    if (isDoctorOnly) {
      usedBreakGlass = await assertDoctorRecordAccess(
        this.prisma,
        this.audit,
        actor,
        order.orderedById === actor!.id,
        'lab_order',
        orderId,
      );
      const hasVerified = order.items.some((i) => i.status === 'VERIFIED');
      if (!hasVerified && !usedBreakGlass) {
        throw new BadRequestException('Lab report is not yet verified');
      }
    }
    if (actor) {
      await this.audit.log({
        userId: actor.id,
        action: 'PHI_LAB_REPORT_PDF',
        entityType: 'lab_order',
        entityId: orderId,
        metadata: { breakGlass: usedBreakGlass },
      });
    }

    const buffer = await this.pdf.generateLabReportPdf(order);
    return { buffer, filename: `${order.orderNumber}_report.pdf` };
  }
}
