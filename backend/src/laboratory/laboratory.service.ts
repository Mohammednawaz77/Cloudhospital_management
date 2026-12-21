import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { generateCode, nextCode } from '../common/utils/code-generator';
import { istDayBounds, istDayBoundsInclusive } from '../common/utils/hospital-date';
import { assertDoctorRecordAccess } from '../common/utils/doctor-access';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';

@Injectable()
export class LaboratoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pdf: PdfService,
  ) {}

  private toPaise(val: number | string | { toString(): string }): number {
    return Math.round(Number(val.toString()) * 100);
  }

  private fromPaise(paise: number): number {
    return Math.round(paise) / 100;
  }

  private parseIstRange(from?: string, to?: string): { start?: Date; end?: Date } {
    const result: { start?: Date; end?: Date } = {};
    if (from) {
      const parsed = new Date(from);
      if (Number.isNaN(parsed.getTime())) throw new BadRequestException('Invalid from date');
      result.start = istDayBoundsInclusive(parsed).start;
    }
    if (to) {
      const parsed = new Date(to);
      if (Number.isNaN(parsed.getTime())) throw new BadRequestException('Invalid to date');
      result.end = istDayBoundsInclusive(parsed).end;
    }
    return result;
  }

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
    input: {
      name?: string;
      code?: string;
      categoryId?: string;
      description?: string | null;
      price?: number;
      sampleType?: string;
      isActive?: boolean;
      parameters?: Array<{
        id?: string;
        name: string;
        unit?: string | null;
        referenceRange?: string | null;
        normalMin?: number | null;
        normalMax?: number | null;
        displayOrder?: number;
      }>;
    },
    actorId?: string,
  ) {
    const before = await this.prisma.labTest.findUnique({
      where: { id },
      include: {
        parameters: {
          include: { _count: { select: { resultParameters: true } } },
        },
      },
    });
    if (!before) throw new NotFoundException('Lab test not found');

    if (input.categoryId) {
      const category = await this.prisma.labCategory.findUnique({ where: { id: input.categoryId } });
      if (!category) throw new BadRequestException('Category not found');
    }

    const referencedIds = new Set(
      before.parameters.filter((p) => p._count.resultParameters > 0).map((p) => p.id),
    );

    if (input.parameters) {
      const existingIds = new Set(before.parameters.map((p) => p.id));
      const incomingIds = input.parameters.filter((p) => p.id).map((p) => p.id as string);
      if (incomingIds.some((pid) => !existingIds.has(pid))) {
        throw new BadRequestException('Parameter does not belong to this test');
      }
      if (incomingIds.length !== new Set(incomingIds).size) {
        throw new BadRequestException('Duplicate parameter in list');
      }
      const removedReferenced = [...referencedIds].filter((pid) => !incomingIds.includes(pid));
      if (removedReferenced.length > 0) {
        throw new BadRequestException(
          'Cannot remove parameters that already have recorded results. Deactivate the test instead if it should no longer be used.',
        );
      }
    }

    const paramData = (p: NonNullable<typeof input.parameters>[number], idx: number) => ({
      name: p.name.trim(),
      unit: p.unit?.trim() || null,
      referenceRange: p.referenceRange?.trim() || null,
      normalMin: p.normalMin ?? null,
      normalMax: p.normalMax ?? null,
      displayOrder: p.displayOrder ?? idx + 1,
    });

    let updated: Awaited<ReturnType<typeof this.prisma.labTest.findUniqueOrThrow>>;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        await tx.labTest.update({
          where: { id },
          data: {
            name: input.name?.trim(),
            code: input.code?.trim().toUpperCase(),
            categoryId: input.categoryId,
            description:
              input.description === undefined ? undefined : input.description?.trim() || null,
            price: input.price,
            sampleType: input.sampleType,
            isActive: input.isActive,
          },
        });

        if (input.parameters) {
          if (referencedIds.size === 0) {
            await tx.labTestParameter.deleteMany({ where: { labTestId: id } });
            await tx.labTestParameter.createMany({
              data: input.parameters.map((p, idx) => ({ labTestId: id, ...paramData(p, idx) })),
            });
          } else {
            const keepIds = new Set(input.parameters.filter((p) => p.id).map((p) => p.id as string));
            const toDelete = before.parameters.filter((p) => !keepIds.has(p.id)).map((p) => p.id);
            if (toDelete.length > 0) {
              await tx.labTestParameter.deleteMany({ where: { id: { in: toDelete } } });
            }
            for (const [idx, p] of input.parameters.entries()) {
              if (p.id) {
                await tx.labTestParameter.update({ where: { id: p.id }, data: paramData(p, idx) });
              } else {
                await tx.labTestParameter.create({ data: { labTestId: id, ...paramData(p, idx) } });
              }
            }
          }
        }

        return tx.labTest.findUniqueOrThrow({
          where: { id },
          include: { parameters: { orderBy: { displayOrder: 'asc' } }, category: true },
        });
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new ConflictException('A lab test with this code already exists');
      }
      if (err?.code === 'P2003') {
        throw new BadRequestException('Category not found');
      }
      throw err;
    }

    if (actorId && input.price !== undefined && input.price !== Number(before.price)) {
      await this.audit.log({
        userId: actorId,
        action: 'LAB_TEST_PRICE_CHANGED',
        entityType: 'lab_test',
        entityId: id,
        metadata: { oldPrice: Number(before.price), newPrice: input.price },
      });
    }
    if (
      actorId &&
      (input.code !== undefined || input.categoryId !== undefined || input.parameters !== undefined)
    ) {
      await this.audit.log({
        userId: actorId,
        action: 'LAB_TEST_UPDATED',
        entityType: 'lab_test',
        entityId: id,
        metadata: {
          ...(input.code !== undefined ? { code: input.code.trim().toUpperCase() } : {}),
          ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
          ...(input.parameters !== undefined ? { parameterCount: input.parameters.length } : {}),
        },
      });
    }
    return updated;
  }

  async listTests(search?: string) {
    // Return active AND inactive tests: the catalogue manager needs to see
    // (and reactivate) inactive tests; the order-creation picker filters
    // isActive client-side.
    const where: Prisma.LabTestWhereInput = {};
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
      parameters: Array<{ name: string; unit?: string | null; referenceRange?: string | null; normalMin?: number | null; normalMax?: number | null; displayOrder?: number }>;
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
            displayOrder: p.displayOrder ?? idx + 1,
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
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, phone: true, address: true } },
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
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, gender: true, ageYears: true, phone: true, address: true } },
        doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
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

  async getCollectionsReport(from?: string, to?: string) {
    const { start, end } = this.parseIstRange(from, to);
    const paidRange: Prisma.DateTimeFilter | undefined =
      start || end
        ? {
            ...(start ? { gte: start } : {}),
            ...(end ? { lte: end } : {}),
          }
        : undefined;
    const issuedRange: Prisma.DateTimeFilter | undefined =
      start || end
        ? {
            ...(start ? { gte: start } : {}),
            ...(end ? { lte: end } : {}),
          }
        : undefined;

    const [payments, refunds, invoices] = await Promise.all([
      this.prisma.payment.findMany({
        where: {
          invoice: { invoiceType: 'LAB' },
          ...(paidRange ? { paidAt: paidRange } : {}),
        },
        orderBy: { paidAt: 'desc' },
        take: 1000,
        include: {
          paymentMethod: { select: { code: true, name: true } },
          invoice: {
            select: {
              invoiceNumber: true,
              patient: {
                select: { patientCode: true, firstName: true, lastName: true, phone: true, address: true },
              },
            },
          },
        },
      }),
      this.prisma.refund.findMany({
        where: {
          invoice: { invoiceType: 'LAB' },
          ...(paidRange ? { refundedAt: paidRange } : {}),
        },
        orderBy: { refundedAt: 'desc' },
        take: 500,
        include: {
          invoice: {
            select: {
              invoiceNumber: true,
              patient: {
                select: { patientCode: true, firstName: true, lastName: true, phone: true, address: true },
              },
            },
          },
        },
      }),
      this.prisma.invoice.findMany({
        where: {
          invoiceType: 'LAB',
          status: { not: 'VOID' },
          ...(issuedRange ? { issuedAt: issuedRange } : {}),
        },
        select: { totalAmount: true, paidAmount: true },
      }),
    ]);

    const userIds = Array.from(
      new Set([
        ...payments.map((p) => p.receivedById),
        ...refunds.map((r) => r.approvedById),
      ]),
    );
    const users = userIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, username: true, fullName: true },
        })
      : [];
    const userName = new Map(users.map((u) => [u.id, u.fullName || u.username]));

    const byMethod = new Map<string, { code: string; name: string; amount: number; count: number }>();
    for (const p of payments) {
      const code = p.paymentMethod?.code || 'OTHER';
      const name = p.paymentMethod?.name || code;
      const current = byMethod.get(code) || { code, name, amount: 0, count: 0 };
      current.amount += Number(p.amount);
      current.count += 1;
      byMethod.set(code, current);
    }

    const grossPaise = payments.reduce((sum, p) => sum + this.toPaise(p.amount), 0);
    const refundPaise = refunds.reduce((sum, r) => sum + this.toPaise(r.amount), 0);
    const billedPaise = invoices.reduce((sum, i) => sum + this.toPaise(i.totalAmount), 0);
    const invoicePaidPaise = invoices.reduce((sum, i) => sum + this.toPaise(i.paidAmount), 0);

    const paymentLedger = payments.map((p) => ({
      id: p.id,
      kind: 'PAYMENT',
      date: p.paidAt,
      receiptNumber: p.receiptNumber,
      invoiceNumber: p.invoice.invoiceNumber,
      patientCode: p.invoice.patient.patientCode,
      patientName: `${p.invoice.patient.firstName} ${p.invoice.patient.lastName}`.trim(),
      phone: p.invoice.patient.phone || '',
      isWalkIn: Boolean(p.invoice.patient.address?.startsWith('WALKIN_LAB')),
      methodCode: p.paymentMethod?.code || 'OTHER',
      methodName: p.paymentMethod?.name || 'Other',
      amount: Number(p.amount),
      referenceNo: p.referenceNo || '',
      receivedById: p.receivedById,
      receivedByName: userName.get(p.receivedById) || '',
    }));

    const refundLedger = refunds.map((r) => ({
      id: r.id,
      kind: 'REFUND',
      date: r.refundedAt,
      receiptNumber: r.refundNumber,
      invoiceNumber: r.invoice.invoiceNumber,
      patientCode: r.invoice.patient.patientCode,
      patientName: `${r.invoice.patient.firstName} ${r.invoice.patient.lastName}`.trim(),
      phone: r.invoice.patient.phone || '',
      isWalkIn: Boolean(r.invoice.patient.address?.startsWith('WALKIN_LAB')),
      methodCode: 'REFUND',
      methodName: 'Refund',
      amount: -Number(r.amount),
      referenceNo: r.reason || '',
      receivedById: r.approvedById,
      receivedByName: userName.get(r.approvedById) || '',
    }));

    const ledger = [...paymentLedger, ...refundLedger].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );

    return {
      from: from || null,
      to: to || null,
      totals: {
        billed: this.fromPaise(billedPaise),
        outstanding: this.fromPaise(Math.max(0, billedPaise - invoicePaidPaise)),
        grossCollected: this.fromPaise(grossPaise),
        cash: this.fromPaise(this.toPaise(byMethod.get('CASH')?.amount || 0)),
        upi: this.fromPaise(this.toPaise(byMethod.get('UPI')?.amount || 0)),
        other: this.fromPaise(
          Array.from(byMethod.values())
            .filter((m) => m.code !== 'CASH' && m.code !== 'UPI')
            .reduce((sum, m) => sum + this.toPaise(m.amount), 0),
        ),
        refunds: this.fromPaise(refundPaise),
        netCollected: this.fromPaise(grossPaise - refundPaise),
      },
      byMethod: Array.from(byMethod.values()).sort((a, b) => b.amount - a.amount),
      payments: paymentLedger,
      refunds: refundLedger,
      ledger,
    };
  }

  async getCollectionsCsv(from?: string, to?: string) {
    const report = await this.getCollectionsReport(from, to);
    const esc = (v: unknown) => {
      const s = String(v ?? '').replaceAll('"', '""');
      return `"${s}"`;
    };
    const lines = [
      ['Date', 'Type', 'Receipt/Refund No', 'Invoice', 'Patient Code', 'Patient Name', 'Phone', 'Walk-in', 'Method', 'Amount', 'Reference/Reason', 'Received By']
        .map(esc)
        .join(','),
    ];
    for (const row of report.ledger) {
      lines.push(
        [
          new Date(row.date).toISOString(),
          row.kind,
          row.receiptNumber,
          row.invoiceNumber,
          row.patientCode,
          row.patientName,
          row.phone,
          row.isWalkIn ? 'Yes' : 'No',
          row.methodName,
          row.amount.toFixed(2),
          row.referenceNo,
          row.receivedByName || row.receivedById,
        ]
          .map(esc)
          .join(','),
      );
    }
    return lines.join('\n');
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
    input: { patientId: string; encounterId?: string; doctorId?: string; priority?: string; clinicalNote?: string; testIds: string[] },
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
        doctorId: input.doctorId || null,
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

  async createWalkInOrder(
    input: {
      firstName: string;
      lastName: string;
      ageYears?: number;
      gender: string;
      phone: string;
      address?: string;
      clinicalNote?: string;
      priority?: string;
      testIds: string[];
      testPrices?: number[];
      paymentMethodCode?: 'CASH' | 'UPI' | null;
      paymentAmount?: number;
      referenceNo?: string;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const uniqueTestIds = Array.from(new Set(input.testIds));
    if (uniqueTestIds.length === 0) throw new BadRequestException('Select at least one lab test');
    const tests = await this.prisma.labTest.findMany({ where: { id: { in: uniqueTestIds } } });
    if (tests.length !== uniqueTestIds.length) {
      throw new BadRequestException('One or more selected lab tests are invalid');
    }

    // Map test prices from input (manual prices) or use catalog prices as default
    const testPriceMap = new Map<string, number>();
    if (input.testPrices && input.testPrices.length === tests.length) {
      tests.forEach((t, idx) => {
        testPriceMap.set(t.id, input.testPrices![idx]);
      });
    } else {
      tests.forEach((t) => testPriceMap.set(t.id, Number(t.price)));
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const patientCode = await nextCode(tx, 'PAT');
      const cleanAddress = input.address?.trim();
      const patient = await tx.patient.create({
        data: {
          patientCode,
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          gender: input.gender,
          ageYears: input.ageYears ?? null,
          phone: input.phone.trim(),
          address: cleanAddress ? `WALKIN_LAB • ${cleanAddress}` : 'WALKIN_LAB',
          medicalHistory: 'Walk-in lab customer (no hospital registration)',
        },
      });

      const order = await tx.labOrder.create({
        data: {
          orderNumber: await nextCode(tx, 'LAB'),
          patientId: patient.id,
          orderedById: actorId,
          priority: input.priority || 'ROUTINE',
          status: 'ORDERED',
          clinicalNote: input.clinicalNote?.trim() || null,
          items: {
            create: tests.map((t) => ({
              labTestId: t.id,
              price: testPriceMap.get(t.id) ?? Number(t.price),
              status: 'PENDING',
            })),
          },
        },
        include: { items: { include: { labTest: true } }, patient: true },
      });

      const subtotalPaise = tests.reduce((sum, t) => sum + this.toPaise(testPriceMap.get(t.id) ?? Number(t.price)), 0);
      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber: generateCode('INV'),
          patientId: patient.id,
          invoiceType: 'LAB',
          subtotal: this.fromPaise(subtotalPaise),
          discount: 0,
          taxAmount: 0,
          totalAmount: this.fromPaise(subtotalPaise),
          paidAmount: 0,
          status: 'ISSUED',
          issuedById: actorId,
          items: {
            create: tests.map((t) => ({
              description: `Lab Test: ${t.name} (${t.code})`,
              itemType: 'LAB',
              quantity: 1,
              unitPrice: this.fromPaise(this.toPaise(t.price)),
              lineTotal: this.fromPaise(this.toPaise(t.price)),
            })),
          },
        },
        include: { patient: true, items: true },
      });

      let payment = null as null | {
        id: string;
        receiptNumber: string;
        amount: unknown;
        paymentMethodId: string;
      };
      if (input.paymentMethodCode) {
        const method = await tx.paymentMethod.findFirst({
          where: { code: input.paymentMethodCode, isActive: true },
        });
        if (!method) throw new BadRequestException('Selected payment method is not available');
        const amountPaise =
          input.paymentAmount !== undefined && input.paymentAmount !== null
            ? this.toPaise(input.paymentAmount)
            : subtotalPaise;
        if (amountPaise <= 0) throw new BadRequestException('Payment amount must be positive');
        if (amountPaise > subtotalPaise) {
          throw new BadRequestException('Payment cannot exceed the lab bill amount');
        }
        payment = await tx.payment.create({
          data: {
            receiptNumber: generateCode('RCP'),
            invoiceId: invoice.id,
            paymentMethodId: method.id,
            amount: this.fromPaise(amountPaise),
            referenceNo: input.referenceNo?.trim() || null,
            receivedById: actorId,
            notes: 'Walk-in lab payment',
          },
        });
        await tx.invoice.update({
          where: { id: invoice.id },
          data: {
            paidAmount: this.fromPaise(amountPaise),
            status: amountPaise >= subtotalPaise ? 'PAID' : 'PARTIAL',
            version: { increment: 1 },
          },
        });
      }

      return { patient, order, invoice, payment };
    });

    await this.audit.log({
      userId: actorId,
      action: 'LAB_ORDER_CREATED',
      entityType: 'lab_order',
      entityId: result.order.id,
      ipAddress,
      metadata: { walkIn: true, patientCode: result.patient.patientCode },
    });
    if (result.payment) {
      await this.audit.log({
        userId: actorId,
        action: 'PAYMENT_RECORDED',
        entityType: 'payment',
        entityId: result.payment.id,
        ipAddress,
        metadata: { walkIn: true, invoiceId: result.invoice.id },
      });
    }
    return result;
  }

  async createInvoiceWithCustomPrices(
    orderId: string,
    input: { items: Array<{ labOrderItemId: string; customPrice: number }>; discount?: number; taxPercent?: number },
    actorId: string,
    ipAddress?: string,
  ) {
    const order = await this.prisma.labOrder.findUnique({
      where: { id: orderId },
      include: { items: { include: { labTest: true } }, patient: true },
    });
    if (!order) throw new NotFoundException('Lab order not found');

    const itemPriceMap = new Map<string, number>();
    for (const item of input.items) {
      itemPriceMap.set(item.labOrderItemId, item.customPrice);
    }

    const items = order.items.map((i) => ({
      labOrderItemId: i.id,
      labTest: i.labTest,
      customPrice: itemPriceMap.has(i.id) ? itemPriceMap.get(i.id)! : Number(i.price),
    }));

    const subtotalPaise = items.reduce((s, i) => s + this.toPaise(i.customPrice), 0);
    const discountPaise = this.toPaise(input.discount || 0);
    const taxPercent = input.taxPercent || 0;
    const taxPaise = Math.round(((subtotalPaise - discountPaise) * taxPercent) / 100);
    const totalPaise = subtotalPaise - discountPaise + taxPaise;

    const invoice = await this.prisma.$transaction(async (tx) => {
      const inv = await tx.invoice.create({
        data: {
          invoiceNumber: generateCode('INV'),
          patientId: order.patientId,
          encounterId: order.encounterId,
          invoiceType: 'LAB',
          subtotal: this.fromPaise(subtotalPaise),
          discount: this.fromPaise(discountPaise),
          taxAmount: this.fromPaise(taxPaise),
          totalAmount: this.fromPaise(totalPaise),
          paidAmount: 0,
          status: 'ISSUED',
          issuedById: actorId,
          items: {
            create: items.map((i) => ({
              description: `Lab Test: ${i.labTest.name} (${i.labTest.code})`,
              itemType: 'LAB',
              referenceId: i.labOrderItemId,
              quantity: 1,
              unitPrice: this.fromPaise(this.toPaise(i.customPrice)),
              lineTotal: this.fromPaise(this.toPaise(i.customPrice)),
            })),
          },
        },
        include: { patient: true, items: true },
      });

      await this.audit.log({
        userId: actorId,
        action: 'LAB_INVOICE_CREATED_CUSTOM',
        entityType: 'invoice',
        entityId: inv.id,
        ipAddress,
        metadata: { labOrderId: orderId, customPrices: true },
      });

      return inv;
    });

    return invoice;
  }

  async recordLabPayment(
    orderId: string,
    input: { paymentMethodId: string; amount: number; totalAmount?: number; referenceNo?: string; notes?: string },
    actorId: string,
    ipAddress?: string,
  ) {
    const order = await this.prisma.labOrder.findUnique({
      where: { id: orderId },
      include: { items: { include: { labTest: true } }, patient: true },
    });
    if (!order) throw new NotFoundException('Lab order not found');

    const method = await this.prisma.paymentMethod.findUnique({
      where: { id: input.paymentMethodId },
    });
    if (!method || !method.isActive) throw new BadRequestException('Selected payment method is not available');

    const amountPaise = this.toPaise(input.amount);
    if (amountPaise <= 0) throw new BadRequestException('Payment amount must be positive');

    // The user-typed total becomes the bill amount
    const totalPaise = input.totalAmount !== undefined ? this.toPaise(input.totalAmount) : null;

    // Find an invoice already linked to this order's items (via InvoiceItem.referenceId)
    const orderItemIds = order.items.map((i) => i.id);
    let invoice = await this.prisma.invoice.findFirst({
      where: {
        invoiceType: 'LAB',
        items: { some: { referenceId: { in: orderItemIds } } },
      },
      include: { items: true },
      orderBy: { issuedAt: 'desc' },
    });

    if (!invoice) {
      // No existing bill for this order — create one with the user-typed total
      const billTotalPaise = totalPaise ?? order.items.reduce((s, i) => s + this.toPaise(Number(i.price)), 0);
      if (amountPaise > billTotalPaise) {
        throw new BadRequestException('Payment cannot exceed the lab bill amount');
      }
      invoice = await this.prisma.invoice.create({
        data: {
          invoiceNumber: generateCode('INV'),
          patientId: order.patientId,
          encounterId: order.encounterId,
          invoiceType: 'LAB',
          subtotal: this.fromPaise(billTotalPaise),
          discount: 0,
          taxAmount: 0,
          totalAmount: this.fromPaise(billTotalPaise),
          paidAmount: 0,
          status: 'ISSUED',
          issuedById: actorId,
          items: {
            create: order.items.map((i) => ({
              description: `Lab Test: ${i.labTest.name} (${i.labTest.code})`,
              itemType: 'LAB',
              referenceId: i.id,
              quantity: 1,
              unitPrice: this.fromPaise(billTotalPaise / order.items.length || 0),
              lineTotal: this.fromPaise(billTotalPaise / order.items.length || 0),
            })),
          },
        },
        include: { patient: true, items: true },
      });
    } else {
      const total = Number(invoice.totalAmount);
      const alreadyPaid = Number(invoice.paidAmount);
      // If a totalAmount was provided and the invoice was just created with catalog prices,
      // update the invoice total to the user-typed amount
      if (totalPaise !== null && totalPaise !== this.toPaise(total)) {
        await this.prisma.invoice.update({
          where: { id: invoice.id },
          data: { totalAmount: this.fromPaise(totalPaise), subtotal: this.fromPaise(totalPaise) },
        });
      }
      if (amountPaise > this.toPaise(total - alreadyPaid)) {
        throw new BadRequestException('Payment cannot exceed the outstanding invoice amount');
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          receiptNumber: generateCode('RCP'),
          invoiceId: invoice.id,
          paymentMethodId: input.paymentMethodId,
          amount: this.fromPaise(amountPaise),
          referenceNo: input.referenceNo?.trim() || null,
          receivedById: actorId,
          notes: input.notes?.trim() || 'Lab order payment',
        },
        include: { paymentMethod: true },
      });

      const refreshedInvoice = await tx.invoice.findUnique({
        where: { id: invoice.id },
      });
      const newPaid = Number(refreshedInvoice!.paidAmount) + amountPaise;
      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount: this.fromPaise(newPaid),
          status: newPaid >= Number(refreshedInvoice!.totalAmount) ? 'PAID' : 'PARTIAL',
          version: { increment: 1 },
        },
      });

      return payment;
    });

    await this.audit.log({
      userId: actorId,
      action: 'LAB_PAYMENT_RECORDED',
      entityType: 'payment',
      entityId: result.id,
      ipAddress,
      metadata: { labOrderId: orderId, invoiceId: invoice.id, amount: input.amount },
    });

    return result;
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
