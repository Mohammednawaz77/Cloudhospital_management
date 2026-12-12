import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { addDays, endOfDay, startOfDay, subDays, startOfWeek, endOfWeek, startOfMonth, endOfMonth } from 'date-fns';
import { toZonedTime as utcToZonedTime, format } from 'date-fns-tz';

const INDIA_TZ = 'Asia/Kolkata';

function getDateRange(period: string, customStart?: string, customEnd?: string) {
  const now = utcToZonedTime(new Date(), INDIA_TZ);
  let start: Date;
  let end: Date;

  switch (period) {
    case 'today':
      start = startOfDay(now);
      end = endOfDay(now);
      break;
    case 'yesterday':
      const yesterday = subDays(now, 1);
      start = startOfDay(yesterday);
      end = endOfDay(yesterday);
      break;
    case 'this_week':
      start = startOfWeek(now, { weekStartsOn: 1 });
      end = endOfWeek(now, { weekStartsOn: 1 });
      break;
    case 'this_month':
      start = startOfMonth(now);
      end = endOfMonth(now);
      break;
    case 'custom':
      if (!customStart || !customEnd) {
        throw new Error('Custom period requires start and end dates');
      }
      start = startOfDay(new Date(customStart));
      end = endOfDay(new Date(customEnd));
      break;
    default:
      start = startOfDay(now);
      end = endOfDay(now);
  }

  return { start, end };
}

interface ReceiptTx {
  id: string;
  receiptNumber: string;
  type: 'receipt';
  source: string;
  amount: number;
  paymentMethod: string;
  paymentMethodCode: string;
  staffId: string;
  staffName: string;
  timestamp: Date;
  invoiceId: string;
  invoiceNumber: string | null;
  referenceNo: string | null;
}

interface RefundTx {
  id: string;
  refundNumber: string;
  type: 'refund';
  source: string;
  amount: number;
  staffId: string;
  staffName: string;
  timestamp: Date;
  invoiceId: string;
  invoiceNumber: string | null;
  reason: string;
}

type Transaction = ReceiptTx | RefundTx;

@Injectable()
export class FinancialDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getCollectionsSummary(
    period: string,
    customStart?: string,
    customEnd?: string,
  ) {
    const { start, end } = getDateRange(period, customStart, customEnd);

    const [payments, refunds, invoices] = await Promise.all([
      this.prisma.payment.findMany({
        where: {
          paidAt: { gte: start, lte: end },
        },
        include: {
          paymentMethod: true,
          invoice: {
            select: { id: true, invoiceNumber: true, invoiceType: true, patientId: true, status: true, totalAmount: true, discount: true },
          },
        },
        orderBy: { paidAt: 'desc' },
      }),
      this.prisma.refund.findMany({
        where: {
          refundedAt: { gte: start, lte: end },
        },
        include: {
          invoice: { select: { id: true, invoiceNumber: true, invoiceType: true } },
        },
        orderBy: { refundedAt: 'desc' },
      }),
      this.prisma.invoice.findMany({
        where: {
          issuedAt: { gte: start, lte: end },
        },
        select: {
          id: true,
          invoiceNumber: true,
          invoiceType: true,
          totalAmount: true,
          discount: true,
          taxAmount: true,
          paidAmount: true,
          status: true,
          issuedAt: true,
        },
        orderBy: { issuedAt: 'desc' },
      }),
    ]);

    // Fetch user details for staff names
    const staffIds = new Set<string>();
    payments.forEach(p => staffIds.add(p.receivedById));
    refunds.forEach(r => staffIds.add(r.approvedById));
    
    const staffUsers = await this.prisma.user.findMany({
      where: { id: { in: Array.from(staffIds) } },
      select: { id: true, username: true, fullName: true },
    });
    
    const staffMap = new Map(staffUsers.map(u => [u.id, u]));

    const receipts: ReceiptTx[] = payments.map((p) => {
      const staff = staffMap.get(p.receivedById);
      return {
        id: p.id,
        receiptNumber: p.receiptNumber,
        type: 'receipt' as const,
        source: p.invoice?.invoiceType || 'UNKNOWN',
        amount: Number(p.amount),
        paymentMethod: p.paymentMethod?.name || 'UNKNOWN',
        paymentMethodCode: p.paymentMethod?.code || 'UNKNOWN',
        staffId: p.receivedById,
        staffName: staff?.fullName || staff?.username || 'Unknown',
        timestamp: p.paidAt,
        invoiceId: p.invoiceId,
        invoiceNumber: p.invoice?.invoiceNumber || null,
        referenceNo: p.referenceNo || null,
      };
    });

    const refundList: RefundTx[] = refunds.map((r) => {
      const staff = staffMap.get(r.approvedById);
      return {
        id: r.id,
        refundNumber: r.refundNumber,
        type: 'refund' as const,
        source: r.invoice?.invoiceType || 'UNKNOWN',
        amount: -Number(r.amount),
        staffId: r.approvedById,
        staffName: staff?.fullName || staff?.username || 'Unknown',
        timestamp: r.refundedAt,
        invoiceId: r.invoiceId,
        invoiceNumber: r.invoice?.invoiceNumber || null,
        reason: r.reason,
      };
    });

    const allTransactions: Transaction[] = [...receipts, ...refundList].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );

    const bySource = {
      RECEPTION: { cash: 0, upi: 0, card: 0, other: 0, net: 0, count: 0 },
      PHARMACY: { cash: 0, upi: 0, card: 0, other: 0, net: 0, count: 0 },
      LAB: { cash: 0, upi: 0, card: 0, other: 0, net: 0, count: 0 },
      IPD: { cash: 0, upi: 0, card: 0, other: 0, net: 0, count: 0 },
      OTHER: { cash: 0, upi: 0, card: 0, other: 0, net: 0, count: 0 },
    };

    const byStaff: Record<string, { name: string; cash: number; upi: number; card: number; other: number; net: number; count: number }> = {};

    for (const tx of receipts) {
      const source = tx.source as keyof typeof bySource;
      const mode = this.getPaymentMode(tx.paymentMethodCode);
      if (bySource[source]) {
        bySource[source][mode] += tx.amount;
        bySource[source].net += tx.amount;
        bySource[source].count += 1;
      }

      if (!byStaff[tx.staffId]) {
        byStaff[tx.staffId] = { name: tx.staffName, cash: 0, upi: 0, card: 0, other: 0, net: 0, count: 0 };
      }
      byStaff[tx.staffId][mode] += tx.amount;
      byStaff[tx.staffId].net += tx.amount;
      byStaff[tx.staffId].count += 1;
    }

    for (const tx of refundList) {
      const source = tx.source as keyof typeof bySource;
      const mode = 'other';
      if (bySource[source]) {
        bySource[source][mode] -= Math.abs(tx.amount);
        bySource[source].net += tx.amount;
        bySource[source].count += 1;
      }
    }

    const overall = {
      cash: 0,
      upi: 0,
      card: 0,
      other: 0,
      gross: 0,
      refunds: 0,
      net: 0,
      receiptCount: 0,
      refundCount: 0,
    };

    for (const source of Object.keys(bySource)) {
      const s = bySource[source as keyof typeof bySource];
      overall.cash += s.cash;
      overall.upi += s.upi;
      overall.card += s.card;
      overall.other += s.other;
      overall.net += s.net;
      overall.receiptCount += s.count;
    }

    overall.refunds = refundList.reduce((sum, r) => sum + Math.abs(r.amount), 0);
    overall.gross = overall.net + overall.refunds;

    const pendingDues = invoices
      .filter((inv) => inv.status !== 'PAID' && inv.status !== 'VOID')
      .reduce((sum, inv) => sum + Number(inv.totalAmount) - Number(inv.paidAmount), 0);

    const discountsGiven = invoices.reduce((sum, inv) => sum + Number(inv.discount), 0);
    const taxCollected = invoices.reduce((sum, inv) => sum + Number(inv.taxAmount), 0);

    return {
      period,
      dateRange: { start: start.toISOString(), end: end.toISOString() },
      overall,
      bySource,
      byStaff: Object.entries(byStaff).map(([id, data]) => ({ staffId: id, ...data })),
      transactions: allTransactions,
      invoices: invoices.map((inv) => ({
        ...inv,
        totalAmount: Number(inv.totalAmount),
        discount: Number(inv.discount),
        taxAmount: Number(inv.taxAmount),
        paidAmount: Number(inv.paidAmount),
        balance: Number(inv.totalAmount) - Number(inv.paidAmount),
      })),
      summary: {
        pendingDues,
        discountsGiven,
        taxCollected,
        totalInvoices: invoices.length,
        paidInvoices: invoices.filter((i) => i.status === 'PAID').length,
        partialInvoices: invoices.filter((i) => i.status === 'PARTIAL').length,
        voidInvoices: invoices.filter((i) => i.status === 'VOID').length,
      },
    };
  }

  private getPaymentMode(code: string): 'cash' | 'upi' | 'card' | 'other' {
    const c = code.toUpperCase();
    if (c === 'CASH') return 'cash';
    if (c === 'UPI') return 'upi';
    if (c === 'CARD') return 'card';
    return 'other';
  }

  async getTransactionDetails(transactionId: string, type: 'receipt' | 'refund') {
    if (type === 'receipt') {
      const payment = await this.prisma.payment.findUnique({
        where: { id: transactionId },
        include: {
          paymentMethod: true,
          invoice: {
            include: {
              patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, phone: true } },
              items: true,
              payments: { include: { paymentMethod: true } },
              refunds: true,
            },
          },
          appointment: { select: { id: true, appointmentCode: true } },
        },
      });
      if (!payment) throw new Error('Payment not found');
      
      // Fetch staff user separately
      const staff = await this.prisma.user.findUnique({
        where: { id: payment.receivedById },
        select: { id: true, username: true, fullName: true },
      });
      
      return { ...payment, receivedBy: staff };
    } else {
      const refund = await this.prisma.refund.findUnique({
        where: { id: transactionId },
        include: {
          invoice: {
            include: {
              patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, phone: true } },
              items: true,
              payments: { include: { paymentMethod: true } },
              refunds: true,
            },
          },
        },
      });
      if (!refund) throw new Error('Refund not found');
      
      // Fetch staff user separately
      const staff = await this.prisma.user.findUnique({
        where: { id: refund.approvedById },
        select: { id: true, username: true, fullName: true },
      });
      
      return { ...refund, approvedBy: staff };
    }
  }

  async exportToCsv(period: string, customStart?: string, customEnd?: string): Promise<string> {
    const data = await this.getCollectionsSummary(period, customStart, customEnd);
    const rows = [
      ['Period', period],
      ['Date Range', `${data.dateRange.start} to ${data.dateRange.end}`],
      [''],
      ['OVERALL SUMMARY'],
      ['Metric', 'Amount (₹)'],
      ['Gross Collections', data.overall.gross.toFixed(2)],
      ['Refunds', data.overall.refunds.toFixed(2)],
      ['Net Collections', data.overall.net.toFixed(2)],
      ['Cash', data.overall.cash.toFixed(2)],
      ['UPI', data.overall.upi.toFixed(2)],
      ['Card', data.overall.card.toFixed(2)],
      ['Other', data.overall.other.toFixed(2)],
      ['Receipt Count', data.overall.receiptCount.toString()],
      ['Refund Count', data.overall.refundCount.toString()],
      [''],
      ['BY SOURCE'],
      ['Source', 'Cash', 'UPI', 'Card', 'Other', 'Net', 'Count'],
      ...Object.entries(data.bySource).map(([source, vals]) => [
        source,
        vals.cash.toFixed(2),
        vals.upi.toFixed(2),
        vals.card.toFixed(2),
        vals.other.toFixed(2),
        vals.net.toFixed(2),
        vals.count.toString(),
      ]),
      [''],
      ['BY STAFF'],
      ['Staff', 'Cash', 'UPI', 'Card', 'Other', 'Net', 'Count'],
      ...data.byStaff.map((s) => [
        s.name,
        s.cash.toFixed(2),
        s.upi.toFixed(2),
        s.card.toFixed(2),
        s.other.toFixed(2),
        s.net.toFixed(2),
        s.count.toString(),
      ]),
      [''],
      ['TRANSACTIONS'],
      ['Date', 'Type', 'Source', 'Receipt/Refund #', 'Amount', 'Mode', 'Staff', 'Invoice', 'Reference'],
      ...data.transactions.map((tx) => [
        format(utcToZonedTime(new Date(tx.timestamp), INDIA_TZ), 'yyyy-MM-dd HH:mm:ss', { timeZone: INDIA_TZ }),
        tx.type,
        tx.source,
        tx.type === 'receipt' ? (tx as ReceiptTx).receiptNumber : (tx as RefundTx).refundNumber,
        tx.amount.toFixed(2),
        tx.type === 'receipt' ? (tx as ReceiptTx).paymentMethod : 'REFUND',
        tx.staffName,
        tx.invoiceNumber || '',
        tx.type === 'receipt' ? (tx as ReceiptTx).referenceNo || '' : '',
      ]),
    ];
    return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  }
}