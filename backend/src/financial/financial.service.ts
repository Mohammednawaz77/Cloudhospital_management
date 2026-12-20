import { Injectable, ForbiddenException, BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { istDayBoundsInclusive, istDateKey } from '../common/utils/hospital-date';

export type FinancePanel = 'LAB' | 'PHARMACY' | 'RECEPTION';

export interface FinanceRange {
  from: Date;
  to: Date;
  fromKey: string;
  toKey: string;
}

const PANEL_LABELS: Record<FinancePanel, string> = {
  LAB: 'Laboratory',
  PHARMACY: 'Pharmacy',
  RECEPTION: 'Reception',
};

const PANEL_INVOICE_TYPES: Record<FinancePanel, string[]> = {
  LAB: ['LAB'],
  PHARMACY: ['PHARMACY'],
  RECEPTION: ['OPD', 'IPD'],
};

const ALL_PANELS: FinancePanel[] = ['LAB', 'PHARMACY', 'RECEPTION'];

function parseRange(from?: string, to?: string): FinanceRange {
  const today = istDateKey(new Date());
  const fromKey = from || today;
  const toKey = to || today;
  if (Number.isNaN(new Date(fromKey).getTime()) || Number.isNaN(new Date(toKey).getTime())) {
    throw new BadRequestException('Invalid date range; expected YYYY-MM-DD');
  }
  if (fromKey > toKey) {
    throw new BadRequestException('from cannot be after to');
  }
  const start = istDayBoundsInclusive(fromKey).start;
  const end = istDayBoundsInclusive(toKey).end;
  return { from: start, to: end, fromKey, toKey };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

@Injectable()
export class FinancialService {
  constructor(private readonly prisma: PrismaService) {}

  allowedPanels(user: AuthenticatedUser): FinancePanel[] {
    const roles = user.roles;
    if (roles.some((r) => ['SUPER_ADMIN', 'HOSPITAL_MANAGER', 'ACCOUNTANT'].includes(r))) {
      return [...ALL_PANELS];
    }
    const panels: FinancePanel[] = [];
    if (roles.includes('LAB_ADMIN')) panels.push('LAB');
    if (roles.some((r) => ['PHARMACIST', 'INVENTORY_MANAGER'].includes(r))) panels.push('PHARMACY');
    if (roles.includes('RECEPTIONIST')) panels.push('RECEPTION');
    return panels;
  }

  private assertPanelAccess(user: AuthenticatedUser, panel: FinancePanel | 'ALL') {
    const allowed = this.allowedPanels(user);
    if (panel === 'ALL') {
      if (allowed.length === 0) {
        throw new ForbiddenException('Your role has no financial dashboard access');
      }
      return;
    }
    if (!allowed.includes(panel)) {
      throw new ForbiddenException('You may only access your own panel financials');
    }
  }

  private resolvePanel(user: AuthenticatedUser, requested?: string): FinancePanel | 'ALL' {
    const allowed = this.allowedPanels(user);
    if (!requested || requested === 'ALL') {
      if (allowed.length === 1) return allowed[0];
      return 'ALL';
    }
    if (!['LAB', 'PHARMACY', 'RECEPTION'].includes(requested)) {
      throw new BadRequestException('panel must be LAB, PHARMACY, RECEPTION or ALL');
    }
    this.assertPanelAccess(user, requested as FinancePanel);
    return requested as FinancePanel;
  }

  private async collect(
    panel: FinancePanel | 'ALL',
    range: FinanceRange,
    paymentMethodCode?: string,
  ) {
    const invoiceTypes = panel === 'ALL' ? Array.from(new Set(ALL_PANELS.flatMap((p) => PANEL_INVOICE_TYPES[p]))) : PANEL_INVOICE_TYPES[panel];

    const baseWhere: Prisma.PaymentWhereInput = {
      paidAt: { gte: range.from, lte: range.to },
      invoice: { invoiceType: { in: invoiceTypes } },
      ...(paymentMethodCode ? { paymentMethod: { code: paymentMethodCode } } : {}),
    };

    const [payments, refunds, credits] = await Promise.all([
      this.prisma.payment.findMany({
        where: baseWhere,
        select: {
          id: true,
          amount: true,
          paidAt: true,
          paymentMethod: { select: { code: true, name: true } },
          invoice: { select: { invoiceType: true, status: true } },
        },
      }),
      this.prisma.refund.findMany({
        where: {
          refundedAt: { gte: range.from, lte: range.to },
          invoice: { invoiceType: { in: invoiceTypes } },
        },
        select: { amount: true, refundedAt: true },
      }),
      this.prisma.creditNote.findMany({
        where: {
          createdAt: { gte: range.from, lte: range.to },
          invoice: { invoiceType: { in: invoiceTypes } },
        },
        select: { amount: true, createdAt: true },
      }),
    ]);

    const sum = (arr: Array<{ amount: Prisma.Decimal | number }>) =>
      arr.reduce((s, x) => s + Number(x.amount), 0);

    const gross = sum(payments);
    const refundTotal = sum(refunds);
    const creditTotal = sum(credits);
    const net = gross - refundTotal - creditTotal;

    const byMethodMap = new Map<string, { code: string; name: string; amount: number; count: number }>();
    for (const p of payments) {
      const code = p.paymentMethod?.code || 'OTHER';
      const name = p.paymentMethod?.name || 'Other';
      const cur = byMethodMap.get(code) || { code, name, amount: 0, count: 0 };
      cur.amount += Number(p.amount);
      cur.count += 1;
      byMethodMap.set(code, cur);
    }
    const byMethod = Array.from(byMethodMap.values()).sort((a, b) => b.amount - a.amount);

    const daily = new Map<string, { amount: number; count: number }>();
    for (const p of payments) {
      const day = istDateKey(p.paidAt);
      const cur = daily.get(day) || { amount: 0, count: 0 };
      cur.amount += Number(p.amount);
      cur.count += 1;
      daily.set(day, cur);
    }
    for (const r of refunds) {
      const day = istDateKey(r.refundedAt);
      const cur = daily.get(day) || { amount: 0, count: 0 };
      cur.amount -= Number(r.amount);
      daily.set(day, cur);
    }
    for (const c of credits) {
      const day = istDateKey(c.createdAt);
      const cur = daily.get(day) || { amount: 0, count: 0 };
      cur.amount -= Number(c.amount);
      daily.set(day, cur);
    }

    return { gross, refundTotal, creditTotal, net, byMethod, daily, paymentCount: payments.length };
  }

  async summary(user: AuthenticatedUser, from?: string, to?: string, panel?: string, paymentMethod?: string) {
    const range = parseRange(from, to);
    const selected = this.resolvePanel(user, panel);

    const panels = ALL_PANELS.filter((p) => selected === 'ALL' || p === selected);
    const results = await Promise.all(
      panels.map((p) => this.collect(p, range, paymentMethod)),
    );

    const panelRows = results.map((r, i) => {
      const panel = panels[i];
      return {
        panel,
        label: PANEL_LABELS[panel],
        gross: round2(r.gross),
        refunds: round2(r.refundTotal),
        credits: round2(r.creditTotal),
        net: round2(r.net),
        transactions: r.paymentCount,
        averageBill: r.paymentCount > 0 ? round2(r.gross / r.paymentCount) : 0,
        byMethod: r.byMethod,
      };
    });

    const combined = results.reduce(
      (acc, r) => {
        acc.gross += r.gross;
        acc.refundTotal += r.refundTotal;
        acc.creditTotal += r.creditTotal;
        acc.net += r.net;
        acc.paymentCount += r.paymentCount;
        return acc;
      },
      { gross: 0, refundTotal: 0, creditTotal: 0, net: 0, paymentCount: 0 },
    );

    const overallByMethod = new Map<string, { code: string; name: string; amount: number; count: number }>();
    for (const r of results) {
      for (const m of r.byMethod) {
        const cur = overallByMethod.get(m.code) || { ...m, amount: 0, count: 0 };
        cur.amount += m.amount;
        cur.count += m.count;
        overallByMethod.set(m.code, cur);
      }
    }

    // Daily trend across the selected scope, IST calendar days (zeros included).
    const dayMap = new Map<string, { amount: number; count: number }>();
    for (const r of results) {
      for (const [day, v] of r.daily) dayMap.set(day, v);
    }
    const dailyTrend: Array<{ date: string; amount: number; count: number }> = [];
    const cursor = new Date(range.from);
    while (cursor <= range.to) {
      const key = istDateKey(cursor);
      const v = dayMap.get(key) || { amount: 0, count: 0 };
      dailyTrend.push({ date: key, amount: round2(v.amount), count: v.count });
      cursor.setDate(cursor.getDate() + 1);
    }

    const overall = {
      gross: round2(combined.gross),
      refunds: round2(combined.refundTotal),
      credits: round2(combined.creditTotal),
      net: round2(combined.net),
      transactions: combined.paymentCount,
      averageBill: combined.paymentCount > 0 ? round2(combined.gross / combined.paymentCount) : 0,
      byMethod: Array.from(overallByMethod.values()).sort((a, b) => b.amount - a.amount),
    };

    return {
      range: { from: range.fromKey, to: range.toKey, timezone: 'Asia/Kolkata' },
      filters: { panel: selected, paymentMethod: paymentMethod || null },
      panels: panelRows,
      overall,
      dailyTrend,
    };
  }

  async transactions(
    user: AuthenticatedUser,
    opts: {
      from?: string;
      to?: string;
      panel?: string;
      paymentMethod?: string;
      status?: string;
      search?: string;
      page?: number;
      pageSize?: number;
    },
  ) {
    const range = parseRange(opts.from, opts.to);
    const selected = this.resolvePanel(user, opts.panel);
    const page = Math.max(1, Math.trunc(opts.page ?? 1));
    const pageSize = Math.min(200, Math.max(1, Math.trunc(opts.pageSize ?? 20)));

    const invoiceTypes = selected === 'ALL'
      ? Array.from(new Set(ALL_PANELS.flatMap((p) => PANEL_INVOICE_TYPES[p])))
      : PANEL_INVOICE_TYPES[selected];

    const where: Prisma.PaymentWhereInput = {
      paidAt: { gte: range.from, lte: range.to },
      invoice: { invoiceType: { in: invoiceTypes } },
      ...(opts.paymentMethod ? { paymentMethod: { code: opts.paymentMethod } } : {}),
      ...(opts.status ? { invoice: { invoiceType: { in: invoiceTypes }, status: opts.status } } : {}),
      ...(opts.search
        ? {
            OR: [
              { receiptNumber: { contains: opts.search, mode: 'insensitive' as const } },
              { invoice: { invoiceNumber: { contains: opts.search, mode: 'insensitive' as const } } },
              { invoice: { patient: { firstName: { contains: opts.search, mode: 'insensitive' as const } } } },
              { invoice: { patient: { lastName: { contains: opts.search, mode: 'insensitive' as const } } } },
              { invoice: { patient: { patientCode: { contains: opts.search, mode: 'insensitive' as const } } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        orderBy: { paidAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          paymentMethod: { select: { code: true, name: true } },
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              invoiceType: true,
              status: true,
              totalAmount: true,
              paidAmount: true,
              creditedAmount: true,
              patient: { select: { patientCode: true, firstName: true, lastName: true, phone: true } },
            },
          },
        },
      }),
      this.prisma.payment.count({ where }),
    ]);

    return {
      range: { from: range.fromKey, to: range.toKey },
      filters: { panel: selected, paymentMethod: opts.paymentMethod || null, status: opts.status || null, search: opts.search || null },
      items: items.map((p) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        amount: Number(p.amount),
        paidAt: p.paidAt,
        referenceNo: p.referenceNo,
        notes: p.notes,
        method: { code: p.paymentMethod.code, name: p.paymentMethod.name },
        invoice: {
          id: p.invoice.id,
          invoiceNumber: p.invoice.invoiceNumber,
          invoiceType: p.invoice.invoiceType,
          status: p.invoice.status,
          totalAmount: Number(p.invoice.totalAmount),
          paidAmount: Number(p.invoice.paidAmount),
          creditedAmount: Number(p.invoice.creditedAmount),
          balance: Number(p.invoice.totalAmount) - Number(p.invoice.paidAmount) - Number(p.invoice.creditedAmount),
        },
        patient: p.invoice.patient,
      })),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async transactionsExport(
    user: AuthenticatedUser,
    opts: {
      from?: string;
      to?: string;
      panel?: string;
      paymentMethod?: string;
      status?: string;
      search?: string;
    },
  ): Promise<string> {
    const range = parseRange(opts.from, opts.to);
    const selected = this.resolvePanel(user, opts.panel);
    const invoiceTypes = selected === 'ALL'
      ? Array.from(new Set(ALL_PANELS.flatMap((p) => PANEL_INVOICE_TYPES[p])))
      : PANEL_INVOICE_TYPES[selected];

    const where: Prisma.PaymentWhereInput = {
      paidAt: { gte: range.from, lte: range.to },
      invoice: { invoiceType: { in: invoiceTypes } },
      ...(opts.paymentMethod ? { paymentMethod: { code: opts.paymentMethod } } : {}),
      ...(opts.status ? { invoice: { invoiceType: { in: invoiceTypes }, status: opts.status } } : {}),
      ...(opts.search
        ? {
            OR: [
              { receiptNumber: { contains: opts.search, mode: 'insensitive' as const } },
              { invoice: { invoiceNumber: { contains: opts.search, mode: 'insensitive' as const } } },
              { invoice: { patient: { patientCode: { contains: opts.search, mode: 'insensitive' as const } } } },
            ],
          }
        : {}),
    };

    const [payments, refunds, credits] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        orderBy: { paidAt: 'desc' },
        take: 5000,
        include: {
          paymentMethod: { select: { code: true, name: true } },
          invoice: {
            select: {
              invoiceNumber: true,
              invoiceType: true,
              status: true,
              patient: { select: { patientCode: true, firstName: true, lastName: true } },
            },
          },
        },
      }),
      this.prisma.refund.findMany({
        where: {
          refundedAt: { gte: range.from, lte: range.to },
          invoice: { invoiceType: { in: invoiceTypes } },
        },
        orderBy: { refundedAt: 'desc' },
        take: 2000,
        include: { invoice: { select: { invoiceNumber: true, invoiceType: true, patient: { select: { patientCode: true, firstName: true, lastName: true } } } } },
      }),
      this.prisma.creditNote.findMany({
        where: {
          createdAt: { gte: range.from, lte: range.to },
          invoice: { invoiceType: { in: invoiceTypes } },
        },
        orderBy: { createdAt: 'desc' },
        take: 2000,
        include: { invoice: { select: { invoiceNumber: true, invoiceType: true, patient: { select: { patientCode: true, firstName: true, lastName: true } } } } },
      }),
    ]);

    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    };

    const rows: string[][] = [
      ['Kind', 'Date', 'Reference', 'Invoice No', 'Invoice Type', 'Status', 'Patient Code', 'Patient Name', 'Payment Method', 'Amount', 'Notes'],
    ];
    for (const p of payments) {
      rows.push([
        'PAYMENT',
        p.paidAt.toISOString(),
        p.receiptNumber,
        p.invoice.invoiceNumber,
        p.invoice.invoiceType,
        p.invoice.status,
        p.invoice.patient.patientCode,
        `${p.invoice.patient.firstName} ${p.invoice.patient.lastName}`.trim(),
        p.paymentMethod.name,
        Number(p.amount).toFixed(2),
        p.notes || '',
      ]);
    }
    for (const r of refunds) {
      rows.push(['REFUND', r.refundedAt.toISOString(), r.refundNumber, r.invoice.invoiceNumber, r.invoice.invoiceType, 'REFUNDED', r.invoice.patient.patientCode, `${r.invoice.patient.firstName} ${r.invoice.patient.lastName}`.trim(), 'REFUND', (-Number(r.amount)).toFixed(2), 'Refund']);
    }
    for (const c of credits) {
      rows.push(['CREDIT_NOTE', c.createdAt.toISOString(), c.creditNoteNumber, c.invoice.invoiceNumber, c.invoice.invoiceType, 'CREDITED', c.invoice.patient.patientCode, `${c.invoice.patient.firstName} ${c.invoice.patient.lastName}`.trim(), 'CREDIT', (-Number(c.amount)).toFixed(2), c.reason]);
    }

    return [rows[0], ...rows.slice(1).map((r) => r.map(esc).join(','))].join('\n');
  }
}