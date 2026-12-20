import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { generateCode, isUniqueViolation } from '../common/utils/code-generator';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import {
  assertDoctorRecordAccess,
  getDoctorIdForUser,
} from '../common/utils/doctor-access';
import { istDateKey } from '../common/utils/hospital-date';

function toPaise(val: number | string | { toString(): string }): number {
  return Math.round(Number(val.toString()) * 100);
}

function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

/**
 * Sequential invoice number per type/year (e.g. LAB-2026-000001).
 * The code_counter upsert is atomic, so concurrent transactions cannot
 * generate the same number. Rolls back with the transaction on failure.
 */
async function nextSequentialInvoiceNumber(
  tx: Prisma.TransactionClient,
  invoiceType: string,
): Promise<string> {
  const year = istDateKey(new Date()).slice(0, 4);
  const counter = await tx.codeCounter.upsert({
    where: { prefix: `${invoiceType}-${year}` },
    update: { value: { increment: 1 } },
    create: { prefix: `${invoiceType}-${year}`, value: 1 },
  });
  return `${invoiceType}-${year}-${String(counter.value).padStart(5, '0')}`;
}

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

  /**
   * Retries a write when a generated human code collides with an existing
   * row (P2002). The code format itself is frozen (generateCode), only the
   * random suffix is regenerated per attempt.
   */
  private async retryOnUniqueViolation<T>(fn: () => Promise<T>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        if (!isUniqueViolation(err)) throw err;
      }
    }
    throw lastError;
  }

  async listInvoicesPage(opts?: {
    status?: string;
    patientId?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    const where: Prisma.InvoiceWhereInput = {};
    if (opts?.status) where.status = opts.status;
    if (opts?.patientId) where.patientId = opts.patientId;
    if (opts?.search) {
      const q = opts.search.trim();
      if (q) {
        where.OR = [
          { invoiceNumber: { contains: q, mode: 'insensitive' } },
          { patient: { firstName: { contains: q, mode: 'insensitive' } } },
          { patient: { lastName: { contains: q, mode: 'insensitive' } } },
          { patient: { patientCode: { contains: q, mode: 'insensitive' } } },
        ];
      }
    }
    const page = Math.max(1, Math.trunc(opts?.page ?? 1));
    const pageSize = Math.min(200, Math.max(1, Math.trunc(opts?.pageSize ?? 50)));
    const [items, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        orderBy: { issuedAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, phone: true } },
          items: true,
          payments: { include: { paymentMethod: true } },
          creditNotes: { select: { id: true, creditNoteNumber: true, amount: true, reason: true, createdAt: true } },
          refunds: true,
        },
      }),
      this.prisma.invoice.count({ where }),
    ]);
    return { items, page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
  }

  async listInvoices(status?: string, patientId?: string) {
    const where: Prisma.InvoiceWhereInput = {};
    if (status) where.status = status;
    if (patientId) where.patientId = patientId;
    return this.prisma.invoice.findMany({
      where,
      orderBy: { issuedAt: 'desc' },
      take: 100,
      include: {
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, phone: true } },
        items: true,
        payments: { include: { paymentMethod: true } },
        refunds: true,
        creditNotes: { select: { id: true, creditNoteNumber: true, amount: true, reason: true, createdAt: true } },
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
      issuedAt?: string;
      items: Array<{ description: string; itemType: string; quantity: number; unitPrice: number }>;
    },
    actor: AuthenticatedUser,
    ipAddress?: string,
  ) {
    const discountPaise = toPaise(input.discount ?? 0);
    if (discountPaise > 0 && !actor.permissions.includes('billing:refund')) {
      throw new ForbiddenException('You are not authorized to apply billing discounts');
    }

    const subtotalPaise = input.items.reduce(
      (s, i) => s + i.quantity * toPaise(i.unitPrice),
      0,
    );
    const taxablePaise = Math.max(0, subtotalPaise - discountPaise);
    const taxPaise = Math.round((taxablePaise * (input.taxPercent ?? 0)) / 100);
    const totalPaise = taxablePaise + taxPaise;

    const invoice = await this.retryOnUniqueViolation(() =>
      this.prisma.$transaction(async (tx) => {
        const invoiceNumber = await nextSequentialInvoiceNumber(tx, input.invoiceType);
        return tx.invoice.create({
          data: {
            invoiceNumber,
            patientId: input.patientId,
            encounterId: input.encounterId || null,
            invoiceType: input.invoiceType,
            subtotal: fromPaise(subtotalPaise),
            discount: fromPaise(discountPaise),
            taxAmount: fromPaise(taxPaise),
            totalAmount: fromPaise(totalPaise),
            paidAmount: 0,
            status: 'ISSUED',
            issuedById: actor.id,
            issuedAt: input.issuedAt ? new Date(input.issuedAt) : undefined,
            items: {
              create: input.items.map((i) => ({
                description: i.description,
                itemType: i.itemType,
                quantity: i.quantity,
                unitPrice: fromPaise(toPaise(i.unitPrice)),
                lineTotal: fromPaise(i.quantity * toPaise(i.unitPrice)),
              })),
            },
          },
          include: { patient: true, items: true },
        });
      }),
    );

    await this.audit.log({
      userId: actor.id,
      action: 'INVOICE_CREATED',
      entityType: 'invoice',
      entityId: invoice.id,
      ipAddress,
    });

    return invoice;
  }

  async createInvoiceFromLabOrder(labOrderId: string, actorId: string, ipAddress?: string) {
    const order = await this.prisma.labOrder.findUnique({
      where: { id: labOrderId },
      include: { items: { include: { labTest: true } } },
    });
    if (!order) throw new NotFoundException('Lab order not found');

    const subtotalPaise = order.items.reduce((s, i) => s + toPaise(i.price), 0);
    const invoice = await this.retryOnUniqueViolation(() =>
      this.prisma.$transaction(async (tx) => {
        const invoiceNumber = await nextSequentialInvoiceNumber(tx, 'LAB');
        return tx.invoice.create({
          data: {
            invoiceNumber,
            patientId: order.patientId,
            encounterId: order.encounterId,
            invoiceType: 'LAB',
            subtotal: fromPaise(subtotalPaise),
            discount: 0,
            taxAmount: 0,
            totalAmount: fromPaise(subtotalPaise),
            paidAmount: 0,
            status: 'ISSUED',
            issuedById: actorId,
            items: {
              create: order.items.map((i) => ({
                description: `Lab Test: ${i.labTest.name} (${i.labTest.code})`,
                itemType: 'LAB',
                referenceId: i.id,
                quantity: 1,
                unitPrice: fromPaise(toPaise(i.price)),
                lineTotal: fromPaise(toPaise(i.price)),
              })),
            },
          },
          include: { patient: true, items: true },
        });
      }),
    );

    await this.audit.log({
      userId: actorId,
      action: 'LAB_INVOICE_CREATED',
      entityType: 'invoice',
      entityId: invoice.id,
      metadata: { labOrderId },
      ipAddress,
    });

    return invoice;
  }

  /**
   * Walk-in lab bill: items with prices, optional discount/tax, and an
   * optional immediate payment (Cash/UPI) that sets PAID or PARTIAL.
   * Sequential LAB-YYYY-NNNNN number, all inside one transaction.
   */
  async createLabInvoice(
    input: {
      patientId: string;
      items: Array<{ description: string; quantity: number; unitPrice: number }>;
      discount?: number;
      taxPercent?: number;
      paymentMethodId?: string;
      amountPaid?: number;
      referenceNo?: string;
      notes?: string;
    },
    actor: AuthenticatedUser,
    ipAddress?: string,
  ) {
    const discountPaise = toPaise(input.discount ?? 0);
    if (discountPaise > 0 && !actor.permissions.includes('billing:refund')) {
      throw new ForbiddenException('You are not authorized to apply billing discounts');
    }

    const subtotalPaise = input.items.reduce(
      (s, i) => s + i.quantity * toPaise(i.unitPrice),
      0,
    );
    const taxablePaise = Math.max(0, subtotalPaise - discountPaise);
    const taxPaise = Math.round((taxablePaise * (input.taxPercent ?? 0)) / 100);
    const totalPaise = taxablePaise + taxPaise;
    const paidPaise = toPaise(input.amountPaid ?? 0);
    if (paidPaise > totalPaise) {
      throw new BadRequestException('Amount paid cannot exceed the invoice total');
    }
    if (paidPaise > 0 && !input.paymentMethodId) {
      throw new BadRequestException('Payment method is required when recording an amount');
    }

    const invoice = await this.retryOnUniqueViolation(() =>
      this.prisma.$transaction(async (tx) => {
        const invoiceNumber = await nextSequentialInvoiceNumber(tx, 'LAB');
        const inv = await tx.invoice.create({
          data: {
            invoiceNumber,
            patientId: input.patientId,
            invoiceType: 'LAB',
            subtotal: fromPaise(subtotalPaise),
            discount: fromPaise(discountPaise),
            taxAmount: fromPaise(taxPaise),
            totalAmount: fromPaise(totalPaise),
            paidAmount: fromPaise(paidPaise),
            creditedAmount: 0,
            status: paidPaise >= totalPaise ? 'PAID' : paidPaise > 0 ? 'PARTIAL' : 'ISSUED',
            issuedById: actor.id,
            items: {
              create: input.items.map((i) => ({
                description: i.description,
                itemType: 'LAB',
                quantity: i.quantity,
                unitPrice: fromPaise(toPaise(i.unitPrice)),
                lineTotal: fromPaise(i.quantity * toPaise(i.unitPrice)),
              })),
            },
          },
          include: { patient: true, items: true },
        });

        if (paidPaise > 0) {
          await tx.payment.create({
            data: {
              receiptNumber: generateCode('RCP'),
              invoiceId: inv.id,
              paymentMethodId: input.paymentMethodId as string,
              amount: fromPaise(paidPaise),
              referenceNo: input.referenceNo || null,
              receivedById: actor.id,
              notes: input.notes || null,
            },
          });
        }

        return inv;
      }),
    );

    await this.audit.log({
      userId: actor.id,
      action: 'LAB_BILL_CREATED',
      entityType: 'invoice',
      entityId: invoice.id,
      metadata: {
        items: input.items.length,
        discount: discountPaise / 100,
        tax: taxPaise / 100,
        amountPaid: paidPaise / 100,
        paymentMethodId: input.paymentMethodId ?? null,
      },
      ipAddress,
    });

    if (paidPaise > 0) {
      await this.audit.log({
        userId: actor.id,
        action: 'PAYMENT_RECORDED',
        entityType: 'invoice',
        entityId: invoice.id,
        metadata: { amount: paidPaise / 100, atCreation: true },
        ipAddress,
      });
    }

    return invoice;
  }

  /**
   * Credit note against an issued invoice (immutability: no edits, only
   * credits/refunds). Cannot exceed the outstanding balance
   * (total - paid - credited). Sets PAID when fully settled.
   */
  async createCreditNote(
    input: { invoiceId: string; amount: number; reason: string; version?: number },
    actorId: string,
    ipAddress?: string,
  ) {
    if (input.amount <= 0) throw new BadRequestException('Credit amount must be positive');
    if (!input.reason || input.reason.trim().length < 2) {
      throw new BadRequestException('Credit reason is required');
    }

    const credit = await this.retryOnUniqueViolation(() =>
      this.prisma.$transaction(async (tx) => {
        const inv = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
        if (!inv) throw new NotFoundException('Invoice not found');
        if (inv.status === 'VOID') throw new BadRequestException('Cannot credit a voided invoice');
        if (input.version !== undefined && inv.version !== input.version) {
          throw new ConflictException('Invoice was modified by another user. Please reload and try again.');
        }

        const balancePaise =
          toPaise(inv.totalAmount) - toPaise(inv.paidAmount) - toPaise(inv.creditedAmount);
        const amountPaise = toPaise(input.amount);
        if (amountPaise > balancePaise) {
          throw new BadRequestException(`Credit exceeds outstanding balance (${fromPaise(balancePaise).toFixed(2)})`);
        }

        const creditNoteNumber = await nextSequentialInvoiceNumber(tx, 'CN');
        const created = await tx.creditNote.create({
          data: {
            creditNoteNumber,
            invoiceId: inv.id,
            amount: fromPaise(amountPaise),
            reason: input.reason.trim(),
            approvedById: actorId,
          },
        });

        const newCreditedPaise = toPaise(inv.creditedAmount) + amountPaise;
        const newStatus = balancePaise - amountPaise <= 0 ? 'PAID' : 'PARTIAL';
        await tx.invoice.update({
          where: { id: inv.id },
          data: {
            creditedAmount: fromPaise(newCreditedPaise),
            status: newStatus,
            version: { increment: 1 },
          },
        });

        return created;
      }),
    );

    await this.audit.log({
      userId: actorId,
      action: 'CREDIT_NOTE_ISSUED',
      entityType: 'credit_note',
      entityId: credit.id,
      metadata: { invoiceId: input.invoiceId, amount: input.amount, reason: input.reason.trim() },
      ipAddress,
    });

    return credit;
  }

  async voidInvoice(invoiceId: string, reason: string, actorId: string, ipAddress?: string) {
    const inv = await this.prisma.invoice.findUnique({ where: { id: invoiceId } });
    if (!inv) throw new NotFoundException('Invoice not found');
    if (inv.status === 'VOID') throw new BadRequestException('Invoice is already void');
    if (toPaise(inv.paidAmount) + toPaise(inv.creditedAmount) > 0) {
      throw new BadRequestException('Cannot void an invoice with active payments or credits; process a refund/credit note first');
    }

    const updated = await this.prisma.invoice.update({
      where: { id: invoiceId },
      data: { status: 'VOID', version: { increment: 1 } },
    });

    await this.audit.log({
      userId: actorId,
      action: 'INVOICE_VOIDED',
      entityType: 'invoice',
      entityId: invoiceId,
      metadata: { reason },
      ipAddress,
    });

    return updated;
  }

  async recordPayment(
    input: { invoiceId: string; paymentMethodId: string; amount: number; referenceNo?: string; notes?: string; version?: number },
    actorId: string,
    ipAddress?: string,
  ) {
    if (input.amount <= 0) throw new BadRequestException('Payment amount must be positive');

    const payment = await this.retryOnUniqueViolation(() =>
      this.prisma.$transaction(async (tx) => {
        const inv = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
        if (!inv) throw new NotFoundException('Invoice not found');
        if (inv.status === 'VOID') throw new BadRequestException('Cannot pay a voided invoice');
        if (input.version !== undefined && inv.version !== input.version) {
          throw new ConflictException('Invoice was modified by another user. Please reload and try again.');
        }

        const remainingPaise =
          toPaise(inv.totalAmount) - toPaise(inv.paidAmount) - toPaise(inv.creditedAmount);
        const payPaise = toPaise(input.amount);
        if (payPaise > remainingPaise) {
          throw new BadRequestException(`Payment exceeds remaining balance (${fromPaise(remainingPaise).toFixed(2)})`);
        }

        const pay = await tx.payment.create({
          data: {
            receiptNumber: generateCode('RCP'),
            invoiceId: inv.id,
            paymentMethodId: input.paymentMethodId,
            amount: fromPaise(payPaise),
            referenceNo: input.referenceNo || null,
            receivedById: actorId,
            notes: input.notes || null,
          },
        });

        const newPaidPaise = toPaise(inv.paidAmount) + payPaise;
        const newStatus = newPaidPaise >= toPaise(inv.totalAmount) ? 'PAID' : 'PARTIAL';

        await tx.invoice.update({
          where: { id: inv.id },
          data: { paidAmount: fromPaise(newPaidPaise), status: newStatus, version: { increment: 1 } },
        });

        return pay;
      }),
    );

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
    input: { invoiceId: string; amount: number; reason: string; version?: number },
    actorId: string,
    ipAddress?: string,
  ) {
    const inv = await this.prisma.invoice.findUnique({ where: { id: input.invoiceId } });
    if (!inv) throw new NotFoundException('Invoice not found');
    if (input.version !== undefined && inv.version !== input.version) {
      throw new ConflictException('Invoice was modified by another user. Please reload and try again.');
    }
    if (input.amount <= 0 || input.amount > Number(inv.paidAmount)) {
      throw new BadRequestException('Refund amount must be between 0 and paid amount');
    }

    const refund = await this.retryOnUniqueViolation(() =>
      this.prisma.$transaction(async (tx) => {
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
            version: { increment: 1 },
          },
        });
        return r;
      }),
    );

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
    const exp = await this.retryOnUniqueViolation(() =>
      this.prisma.expense.create({
        data: {
          expenseCode: generateCode('EXP'),
          category: input.category,
          description: input.description,
          amount: input.amount,
          incurredAt: new Date(input.incurredAt),
          recordedById: actorId,
        },
      }),
    );
    await this.audit.log({ userId: actorId, action: 'EXPENSE_CREATED', entityType: 'expense', entityId: exp.id });
    return exp;
  }

  async getInvoicePdf(
    id: string,
    actor?: AuthenticatedUser,
    duplicate = false,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const inv = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        patient: true,
        items: true,
        encounter: {
          include: {
            consultations: { select: { doctorId: true } },
            appointment: { select: { doctorId: true } },
          },
        },
      },
    });
    if (!inv) throw new NotFoundException('Invoice not found');

    let usedBreakGlass = false;
    if (actor) {
      const ownDocId = await getDoctorIdForUser(this.prisma, actor.id);
      const owns =
        !!ownDocId &&
        (!!inv.encounter?.consultations.some((c) => c.doctorId === ownDocId) ||
          inv.encounter?.appointment?.doctorId === ownDocId);
      usedBreakGlass = await assertDoctorRecordAccess(
        this.prisma,
        this.audit,
        actor,
        owns,
        'invoice',
        inv.id,
      );
      await this.audit.log({
        userId: actor.id,
        action: 'PDF_INVOICE_VIEW',
        entityType: 'invoice',
        entityId: inv.id,
        metadata: { breakGlass: usedBreakGlass },
      });
    }

    const buffer = await this.pdf.generateInvoicePdf({ ...inv, duplicate });
    return { buffer, filename: `${inv.invoiceNumber}${duplicate ? ' (DUPLICATE)' : ''}.pdf` };
  }

  async getInvoicePrintData(id: string) {
    return this.prisma.invoice.findUnique({
      where: { id },
      include: {
        patient: true,
        items: true,
        payments: { include: { paymentMethod: true } },
        creditNotes: true,
        refunds: true,
      },
    });
  }

  async getReceiptPdf(paymentId: string, actor?: AuthenticatedUser): Promise<{ buffer: Buffer; filename: string }> {
    const pay = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        paymentMethod: true,
        appointment: {
          include: {
            department: true,
            doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
          },
        },
        invoice: {
          include: {
            patient: true,
            encounter: {
              include: {
                consultations: { select: { doctorId: true } },
                appointment: { select: { doctorId: true } },
              },
            },
          },
        },
      },
    });
    if (!pay) throw new NotFoundException('Payment not found');

    let usedBreakGlass = false;
    if (actor) {
      const ownDocId = await getDoctorIdForUser(this.prisma, actor.id);
      const owns =
        !!ownDocId &&
        (!!pay.invoice.encounter?.consultations.some((c) => c.doctorId === ownDocId) ||
          pay.invoice.encounter?.appointment?.doctorId === ownDocId ||
          pay.appointment?.doctorId === ownDocId);
      usedBreakGlass = await assertDoctorRecordAccess(
        this.prisma,
        this.audit,
        actor,
        owns,
        'invoice',
        pay.invoice.id,
      );
      await this.audit.log({
        userId: actor.id,
        action: 'PDF_PAYMENT_RECEIPT_VIEW',
        entityType: 'invoice',
        entityId: pay.invoice.id,
        metadata: { breakGlass: usedBreakGlass },
      });
    }

    const buffer = await this.pdf.generateReceiptPdf(pay);
    return { buffer, filename: `${pay.receiptNumber}.pdf` };
  }
}
