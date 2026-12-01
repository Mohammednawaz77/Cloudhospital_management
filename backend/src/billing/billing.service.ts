import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { generateCode } from '../common/utils/code-generator';

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pdf: PdfService,
  ) {}

  async listPaymentMethods() {
    return this.prisma.paymentMethod.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  }

  async listInvoices(status?: string) {
    return this.prisma.invoice.findMany({
      where: status ? { status } : {},
      orderBy: { issuedAt: 'desc' },
      take: 100,
      include: {
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, phone: true } },
        items: true,
        payments: { include: { paymentMethod: true } },
        refunds: true,
      },
    });
  }

  async createInvoice(
    input: {
      patientId: string;
      encounterId?: string;
      invoiceType: string;
      discount?: number;
      taxPercent?: number;
      items: Array<{ description: string; itemType: string; quantity: number; unitPrice: number }>;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const subtotal = input.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
    const discount = input.discount ?? 0;
    const taxAmount = ((Math.max(0, subtotal - discount)) * (input.taxPercent ?? 0)) / 100;
    const totalAmount = Math.max(0, subtotal - discount + taxAmount);

    const invoice = await this.prisma.invoice.create({
      data: {
        invoiceNumber: generateCode('INV'),
        patientId: input.patientId,
        encounterId: input.encounterId || null,
        invoiceType: input.invoiceType,
        subtotal,
        discount,
        taxAmount,
        totalAmount,
        paidAmount: 0,
        status: 'ISSUED',
        issuedById: actorId,
        items: {
          create: input.items.map((i) => ({
            description: i.description,
            itemType: i.itemType,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            lineTotal: i.quantity * i.unitPrice,
          })),
        },
      },
      include: { patient: true, items: true },
    });

    await this.audit.log({
      userId: actorId,
      action: 'INVOICE_CREATED',
      entityType: 'invoice',
      entityId: invoice.id,
      ipAddress,
    });

    return invoice;
  }

  async recordPayment(
    input: { invoiceId: string; paymentMethodId: string; amount: number; referenceNo?: string; notes?: string },
    actorId: string,
    ipAddress?: string,
  ) {
    if (input.amount <= 0) throw new BadRequestException('Payment amount must be positive');

    const payment = await this.prisma.$transaction(async (tx) => {
      const inv = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
      if (!inv) throw new NotFoundException('Invoice not found');
      if (inv.status === 'VOID') throw new BadRequestException('Cannot pay a voided invoice');

      const remaining = Number(inv.totalAmount) - Number(inv.paidAmount);
      if (input.amount > remaining + 0.01) {
        throw new BadRequestException(`Payment exceeds remaining balance (${remaining.toFixed(2)})`);
      }

      const pay = await tx.payment.create({
        data: {
          receiptNumber: generateCode('RCP'),
          invoiceId: inv.id,
          paymentMethodId: input.paymentMethodId,
          amount: input.amount,
          referenceNo: input.referenceNo || null,
          receivedById: actorId,
          notes: input.notes || null,
        },
      });

      const newPaid = Number(inv.paidAmount) + input.amount;
      const newStatus = newPaid >= Number(inv.totalAmount) - 0.01 ? 'PAID' : 'PARTIAL';

      await tx.invoice.update({
        where: { id: inv.id },
        data: { paidAmount: newPaid, status: newStatus },
      });

      return pay;
    });

    await this.audit.log({
      userId: actorId,
      action: 'PAYMENT_RECORDED',
      entityType: 'payment',
      entityId: payment.id,
      ipAddress,
    });

    return payment;
  }

  async recordRefund(
    input: { invoiceId: string; amount: number; reason: string },
    actorId: string,
    ipAddress?: string,
  ) {
    const inv = await this.prisma.invoice.findUnique({ where: { id: input.invoiceId } });
    if (!inv) throw new NotFoundException('Invoice not found');
    if (input.amount <= 0 || input.amount > Number(inv.paidAmount)) {
      throw new BadRequestException('Refund amount must be between 0 and paid amount');
    }

    const refund = await this.prisma.$transaction(async (tx) => {
      const r = await tx.refund.create({
        data: {
          refundNumber: generateCode('RFD'),
          invoiceId: inv.id,
          amount: input.amount,
          reason: input.reason,
          approvedById: actorId,
        },
      });
      const nextPaid = Math.max(0, Number(inv.paidAmount) - input.amount);
      await tx.invoice.update({
        where: { id: inv.id },
        data: {
          paidAmount: nextPaid,
          status: nextPaid === 0 ? 'ISSUED' : 'PARTIAL',
        },
      });
      return r;
    });

    await this.audit.log({
      userId: actorId,
      action: 'REFUND_ISSUED',
      entityType: 'refund',
      entityId: refund.id,
      ipAddress,
    });

    return refund;
  }

  async listExpenses() {
    return this.prisma.expense.findMany({ orderBy: { incurredAt: 'desc' }, take: 100 });
  }

  async createExpense(
    input: { category: string; description: string; amount: number; incurredAt: string },
    actorId: string,
  ) {
    const exp = await this.prisma.expense.create({
      data: {
        expenseCode: generateCode('EXP'),
        category: input.category,
        description: input.description,
        amount: input.amount,
        incurredAt: new Date(input.incurredAt),
        recordedById: actorId,
      },
    });
    await this.audit.log({ userId: actorId, action: 'EXPENSE_CREATED', entityType: 'expense', entityId: exp.id });
    return exp;
  }

  async getInvoicePdf(id: string): Promise<{ buffer: Buffer; filename: string }> {
    const inv = await this.prisma.invoice.findUnique({
      where: { id },
      include: { patient: true, items: true },
    });
    if (!inv) throw new NotFoundException('Invoice not found');
    const buffer = await this.pdf.generateInvoicePdf(inv);
    return { buffer, filename: `${inv.invoiceNumber}.pdf` };
  }

  async getReceiptPdf(paymentId: string): Promise<{ buffer: Buffer; filename: string }> {
    const pay = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        paymentMethod: true,
        invoice: { include: { patient: true } },
      },
    });
    if (!pay) throw new NotFoundException('Payment not found');
    const buffer = await this.pdf.generateReceiptPdf(pay);
    return { buffer, filename: `${pay.receiptNumber}.pdf` };
  }
}
