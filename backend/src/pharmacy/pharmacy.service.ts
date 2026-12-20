import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { generateCode, nextCode } from '../common/utils/code-generator';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import {
  assertDoctorRecordAccess,
  getDoctorIdForUser,
} from '../common/utils/doctor-access';
import { istTodayStart, istDayBoundsInclusive } from '../common/utils/hospital-date';

@Injectable()
export class PharmacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pdf: PdfService,
  ) {}

  private toPaise(val: number | string | { toString(): string }): number {
    if (typeof val === 'number') return Math.round(val * 100);
    if (typeof val === 'string') return Math.round(parseFloat(val) * 100);
    return Math.round(parseFloat(val.toString()) * 100);
  }

  private fromPaise(paise: number): number {
    return paise / 100;
  }

  private parseIstRange(from?: string, to?: string): { start?: Date; end?: Date } {
    const start = from ? new Date(`${from}T00:00:00+05:30`) : undefined;
    const end = to ? new Date(`${to}T23:59:59.999+05:30`) : undefined;
    return { start, end };
  }

  async listMedicines(search?: string) {
    const where: Prisma.MedicineWhereInput = { deletedAt: null };
    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { code: { contains: q, mode: 'insensitive' } },
        { brandName: { contains: q, mode: 'insensitive' } },
        { genericName: { contains: q, mode: 'insensitive' } },
      ];
    }

    const meds = await this.prisma.medicine.findMany({
      where,
      orderBy: { brandName: 'asc' },
      include: {
        batches: {
          where: { quantityOnHand: { gt: 0 } },
          orderBy: { expiryDate: 'asc' },
        },
      },
    });

    return meds.map((m) => ({
      ...m,
      totalStock: m.batches.reduce((s, b) => s + b.quantityOnHand, 0),
    }));
  }

  async listStock() {
    const today = istTodayStart();

    const batches = await this.prisma.medicineBatch.findMany({
      where: {
        quantityOnHand: { gt: 0 },
        expiryDate: { gte: today },
      },
      orderBy: [{ medicine: { brandName: 'asc' } }, { expiryDate: 'asc' }],
      include: {
        medicine: {
          select: {
            id: true,
            brandName: true,
            code: true,
            baseUnit: true,
            reorderLevel: true,
          },
        },
      },
    });

    return batches.map((b) => ({
      id: b.id,
      batchNumber: b.batchNumber,
      expiryDate: b.expiryDate.toISOString().split('T')[0],
      quantity: b.quantityOnHand,
      sellingPrice: b.sellingPrice.toString(),
      medicine: {
        id: b.medicine.id,
        brandName: b.medicine.brandName,
        code: b.medicine.code,
        baseUnit: b.medicine.baseUnit,
        reorderLevel: b.medicine.reorderLevel,
      },
    }));
  }

  async createMedicine(
    input: {
      code: string;
      genericName: string;
      brandName: string;
      category: string;
      manufacturer?: string;
      strength?: string;
      dosageForm: string;
      reorderLevel?: number;
      taxPercent?: number;
      baseUnit?: string;
      packName?: string;
      packSize?: number;
      unitPrice?: number;
      packPrice?: number;
      initialStock?: number;
      expiryDate?: string;
    },
    actorId: string,
  ) {
    const packSize = input.packSize && input.packSize > 0 ? input.packSize : 1;
    let packPrice = input.packPrice ?? null;

    // Auto-calculate pack price if unit price and pack size are provided
    if (packPrice === null && input.unitPrice !== undefined && input.unitPrice !== null && packSize > 0) {
      packPrice = input.unitPrice * packSize;
    }

    const med = await this.prisma.$transaction(async (tx) => {
      const created = await tx.medicine.create({
        data: {
          code: input.code.toUpperCase(),
          genericName: input.genericName,
          brandName: input.brandName,
          category: input.category,
          manufacturer: input.manufacturer || null,
          strength: input.strength || null,
          dosageForm: input.dosageForm,
          reorderLevel: input.reorderLevel ?? 10,
          taxPercent: input.taxPercent ?? 0,
          baseUnit: input.baseUnit || 'Tablet',
          packName: input.packName || null,
          packSize,
          unitPrice: input.unitPrice ?? null,
          packPrice,
        },
      });

      // Create initial stock batch if provided
      if (input.initialStock !== undefined && input.initialStock > 0 && input.expiryDate) {
        const sellingPrice = packPrice ?? input.unitPrice ?? 0;
        const batch = await tx.medicineBatch.create({
          data: {
            medicineId: created.id,
            batchNumber: `INIT-${Date.now().toString(36).toUpperCase()}`,
            expiryDate: new Date(input.expiryDate),
            purchasePrice: 0,
            sellingPrice,
            quantityOnHand: input.initialStock,
          },
        });
        await tx.stockMovement.create({
          data: {
            medicineId: created.id,
            batchId: batch.id,
            movementType: 'INITIAL_STOCK',
            quantityDelta: input.initialStock,
            balanceAfter: input.initialStock,
            referenceType: 'MEDICINE_CREATED',
            referenceId: created.id,
            performedById: actorId,
            notes: `Initial stock for ${created.brandName}`,
          },
        });
      }

      return created;
    });

    await this.audit.log({ userId: actorId, action: 'MEDICINE_CREATED', entityType: 'medicine', entityId: med.id });
    return med;
  }

  async addStock(
    input: {
      medicineId: string;
      quantity: number;
      batchNumber?: string;
      expiryDate?: string;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const med = await this.prisma.medicine.findUnique({ where: { id: input.medicineId } });
    if (!med) throw new NotFoundException('Medicine not found');

    const batchNumber = input.batchNumber || `STK-${Date.now().toString(36).toUpperCase()}`;
    const expiryDate = input.expiryDate ? new Date(input.expiryDate) : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    const sellingPrice = med.packPrice ?? med.unitPrice ?? 0;

    const result = await this.prisma.$transaction(async (tx) => {
      // Check if batch with same number exists for this medicine
      let batch = await tx.medicineBatch.findUnique({
        where: { medicineId_batchNumber: { medicineId: input.medicineId, batchNumber } },
      });

      if (batch) {
        // Update existing batch
        batch = await tx.medicineBatch.update({
          where: { id: batch.id },
          data: {
            quantityOnHand: { increment: input.quantity },
            expiryDate,
            sellingPrice,
            version: { increment: 1 },
          },
        });
      } else {
        // Create new batch
        batch = await tx.medicineBatch.create({
          data: {
            medicineId: input.medicineId,
            batchNumber,
            expiryDate,
            purchasePrice: 0,
            sellingPrice,
            quantityOnHand: input.quantity,
          },
        });
      }

      await tx.stockMovement.create({
        data: {
          medicineId: input.medicineId,
          batchId: batch.id,
          movementType: 'STOCK_ADD',
          quantityDelta: input.quantity,
          balanceAfter: batch.quantityOnHand,
          referenceType: 'STOCK_ADDITION',
          referenceId: batch.id,
          performedById: actorId,
          notes: `Stock added: ${input.quantity} ${med.baseUnit}`,
        },
      });

      return batch;
    });

    await this.audit.log({
      userId: actorId,
      action: 'STOCK_ADDED',
      entityType: 'medicine_batch',
      entityId: result.id,
      ipAddress,
    });

    return result;
  }

  async listActivePrescriptions() {
    return this.prisma.prescription.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        patient: { select: { id: true, patientCode: true, firstName: true, lastName: true } },
        consultation: {
          include: {
            doctor: { include: { staff: { select: { firstName: true, lastName: true } } } },
          },
        },
        items: {
          include: { medicine: { select: { id: true, brandName: true, code: true } } },
        },
      },
    });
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
          invoice: { invoiceType: 'PHARMACY' },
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
          invoice: { invoiceType: 'PHARMACY' },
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
          invoiceType: 'PHARMACY',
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
      amount: Number(r.amount),
      approvedById: r.approvedById,
      approvedByName: userName.get(r.approvedById) || '',
    }));

    const ledger = [...paymentLedger, ...refundLedger]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const totals = {
      cash: 0,
      upi: 0,
      card: 0,
      other: 0,
      grossCollected: 0,
      refunds: 0,
      netCollected: 0,
      billed: 0,
      outstanding: 0,
    };
    for (const [code, m] of byMethod.entries()) {
      const lc = code.toLowerCase();
      if (lc === 'cash') totals.cash = m.amount;
      else if (lc === 'upi') totals.upi = m.amount;
      else if (lc === 'card') totals.card = m.amount;
      else totals.other += m.amount;
      totals.grossCollected += m.amount;
    }
    totals.refunds = refundPaise / 100;
    totals.netCollected = totals.grossCollected - totals.refunds;
    totals.billed = billedPaise / 100;
    totals.outstanding = totals.billed - totals.netCollected;

    return { totals, byMethod: Object.fromEntries(byMethod), ledger };
  }

  async getCollectionsCsv(from?: string, to?: string): Promise<string> {
    const { ledger } = await this.getCollectionsReport(from, to);
    const header = 'Kind,Date,Receipt,Invoice,PatientCode,PatientName,Method,Amount,Reference,ReceivedBy';
    const rows = ledger.map((l) => {
      const isPayment = 'methodName' in l && 'referenceNo' in l && 'receivedByName' in l;
      const method = isPayment ? l.methodName : 'REFUND';
      const reference = isPayment ? (l.referenceNo || '') : '';
      const receivedBy = isPayment ? (l.receivedByName || '') : (l.approvedByName || '');
      return [l.kind, l.date.toISOString(), l.receiptNumber, l.invoiceNumber, l.patientCode, l.patientName, method, l.amount.toFixed(2), reference, receivedBy].join(',');
    });
    return [header, ...rows].join('\n');
  }

  async listSales() {
    return this.prisma.pharmacySale.findMany({
      orderBy: { soldAt: 'desc' },
      take: 100,
      include: {
        patient: { select: { patientCode: true, firstName: true, lastName: true } },
        items: { include: { medicine: { select: { brandName: true, code: true } }, batch: { select: { batchNumber: true } } } },
        returns: true,
      },
    });
  }

  async createSale(
    input: {
      patientId?: string;
      prescriptionId?: string;
      customerName?: string;
      discount?: number;
      paymentMethodId?: string;
      items: Array<{ medicineId: string; quantity: number; unit?: 'base' | 'pack' }>;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const today = istTodayStart();

    const sale = await this.prisma.$transaction(async (tx) => {
      let resolvedPatientId = input.patientId || null;
      if (input.prescriptionId) {
        const rx = await tx.prescription.findUnique({ where: { id: input.prescriptionId } });
        if (!rx) throw new NotFoundException('Prescription not found');
        if (rx.status !== 'ACTIVE') {
          throw new BadRequestException('Prescription has already been dispensed or closed');
        }
        resolvedPatientId = rx.patientId;
      }

      let subtotal = 0;
      let taxTotal = 0;
      const saleItemsData: Array<{
        medicineId: string;
        batchId: string;
        quantity: number;
        unitPrice: number;
        taxAmount: number;
        lineTotal: number;
        newBalance: number;
      }> = [];

      for (const reqItem of input.items) {
        const med = await tx.medicine.findUnique({ where: { id: reqItem.medicineId } });
        if (!med) throw new NotFoundException('Medicine not found');

        const packSize = med.packSize && med.packSize > 0 ? med.packSize : 1;
        const sellByPack = reqItem.unit === 'pack' && packSize > 1;
        const reqQtyBase = sellByPack ? reqItem.quantity * packSize : reqItem.quantity;

        // Effective price per BASE unit (from medicine catalog; batch.sellingPrice as fallback)
        let perBasePrice: number;
        if (sellByPack) {
          const pack = med.packPrice != null ? Number(med.packPrice) : null;
          if (pack == null) {
            throw new BadRequestException(`Pack price not set for ${med.brandName}`);
          }
          perBasePrice = pack / packSize;
        } else {
          const unit = Number(med.unitPrice ?? 0);
          if (unit <= 0) {
            throw new BadRequestException(`Unit price not set for ${med.brandName}`);
          }
          perBasePrice = unit;
        }

        // FEFO: earliest expiry first, non-expired, stock > 0
        const batches = await tx.medicineBatch.findMany({
          where: {
            medicineId: reqItem.medicineId,
            quantityOnHand: { gt: 0 },
            expiryDate: { gte: today },
          },
          orderBy: { expiryDate: 'asc' },
        });

        const available = batches.reduce((s, b) => s + b.quantityOnHand, 0);
        if (available < reqQtyBase) {
          throw new BadRequestException(
            `Insufficient non-expired stock for ${med.brandName}. Available: ${available} ${med.baseUnit}, Requested: ${reqQtyBase}`,
          );
        }

        let remaining = reqQtyBase;
        for (const batch of batches) {
          if (remaining <= 0) break;
          const takeQty = Math.min(remaining, batch.quantityOnHand);
          const unitPrice = perBasePrice;
          const lineSub = takeQty * unitPrice;
          const lineTax = (lineSub * Number(med.taxPercent)) / 100;
          const lineTotal = lineSub + lineTax;

          subtotal += lineSub;
          taxTotal += lineTax;

          const updatedBatch = await tx.medicineBatch.update({
            where: { id: batch.id },
            data: { quantityOnHand: { decrement: takeQty }, version: { increment: 1 } },
          });

          saleItemsData.push({
            medicineId: med.id,
            batchId: batch.id,
            quantity: takeQty,
            unitPrice,
            taxAmount: lineTax,
            lineTotal,
            newBalance: updatedBatch.quantityOnHand,
          });

          remaining -= takeQty;
        }
      }

      const discount = input.discount ?? 0;
      const totalAmount = Math.max(0, subtotal + taxTotal - discount);

      const createdSale = await tx.pharmacySale.create({
        data: {
          saleNumber: await nextCode(tx, 'PHM'),
          patientId: resolvedPatientId,
          prescriptionId: input.prescriptionId || null,
          customerName: input.customerName || null,
          subtotal,
          taxAmount: taxTotal,
          discount,
          totalAmount,
          status: 'COMPLETED',
          soldById: actorId,
          items: {
            create: saleItemsData.map((s) => ({
              medicineId: s.medicineId,
              batchId: s.batchId,
              quantity: s.quantity,
              unitPrice: s.unitPrice,
              taxAmount: s.taxAmount,
              lineTotal: s.lineTotal,
            })),
          },
        },
        include: { items: { include: { medicine: true } }, patient: true },
      });

      for (const s of saleItemsData) {
        await tx.stockMovement.create({
          data: {
            medicineId: s.medicineId,
            batchId: s.batchId,
            movementType: 'SALE',
            quantityDelta: -s.quantity,
            balanceAfter: s.newBalance,
            referenceType: 'PHARMACY_SALE',
            referenceId: createdSale.id,
            performedById: actorId,
            notes: `Dispensed in ${createdSale.saleNumber}`,
          },
        });
      }

      if (input.prescriptionId) {
        await tx.prescription.update({
          where: { id: input.prescriptionId },
          data: { status: 'DISPENSED' },
        });
      }

      if (resolvedPatientId) {
        await tx.invoice.create({
          data: {
            invoiceNumber: generateCode('INV'),
            patientId: resolvedPatientId,
            invoiceType: 'PHARMACY',
            subtotal,
            discount,
            taxAmount: taxTotal,
            totalAmount,
            paidAmount: totalAmount,
            status: 'PAID',
            issuedById: actorId,
            items: {
              create: createdSale.items.map((i) => ({
                description: `${i.medicine.brandName} (${i.medicine.code})`,
                itemType: 'PHARMACY',
                referenceId: i.id,
                quantity: i.quantity,
                unitPrice: i.unitPrice,
                lineTotal: i.lineTotal,
              })),
            },
          },
        });

        // Record the payment so pharmacy sales appear in the financial dashboard
        const pm = input.paymentMethodId
          ? await tx.paymentMethod.findUnique({ where: { id: input.paymentMethodId } })
          : await tx.paymentMethod.findFirst({ where: { code: 'CASH', isActive: true } });
        if (pm) {
          await tx.payment.create({
            data: {
              receiptNumber: generateCode('RCP'),
              invoiceId: createdSale.id,
              paymentMethodId: pm.id,
              amount: totalAmount,
              receivedById: actorId,
              notes: 'Pharmacy sale payment',
            },
          });
        }
      }

      return createdSale;
    });

    await this.audit.log({
      userId: actorId,
      action: 'PHARMACY_SALE_CREATED',
      entityType: 'pharmacy_sale',
      entityId: sale.id,
      ipAddress,
    });

    return sale;
  }

  async returnSale(
    saleId: string,
    reason: string,
    actorId: string,
    ipAddress?: string,
  ) {
    const sale = await this.prisma.pharmacySale.findUnique({
      where: { id: saleId },
      include: { items: true },
    });
    if (!sale) throw new NotFoundException('Pharmacy sale not found');
    if (sale.status === 'RETURNED') {
      throw new BadRequestException('Sale has already been returned');
    }

    const ret = await this.prisma.$transaction(async (tx) => {
      const salesReturn = await tx.salesReturn.create({
        data: {
          pharmacySaleId: sale.id,
          returnNumber: generateCode('RET'),
          reason,
          refundAmount: sale.totalAmount,
          processedById: actorId,
        },
      });

      for (const item of sale.items) {
        const updatedBatch = await tx.medicineBatch.update({
          where: { id: item.batchId },
          data: { quantityOnHand: { increment: item.quantity }, version: { increment: 1 } },
        });
        await tx.stockMovement.create({
          data: {
            medicineId: item.medicineId,
            batchId: item.batchId,
            movementType: 'RETURN',
            quantityDelta: item.quantity,
            balanceAfter: updatedBatch.quantityOnHand,
            referenceType: 'SALES_RETURN',
            referenceId: salesReturn.id,
            performedById: actorId,
            notes: reason,
          },
        });
      }

      await tx.pharmacySale.update({
        where: { id: sale.id },
        data: { status: 'RETURNED' },
      });

      return salesReturn;
    });

    await this.audit.log({
      userId: actorId,
      action: 'PHARMACY_SALE_RETURNED',
      entityType: 'sales_return',
      entityId: ret.id,
      metadata: { reason, saleId },
      ipAddress,
    });

    return ret;
  }

  async getSaleInvoicePdf(saleId: string, actor?: AuthenticatedUser): Promise<{ buffer: Buffer; filename: string }> {
    const sale = await this.prisma.pharmacySale.findUnique({
      where: { id: saleId },
      include: {
        patient: true,
        items: { include: { medicine: true } },
        prescription: {
          include: { consultation: { select: { doctorId: true } } },
        },
      },
    });
    if (!sale) throw new NotFoundException('Pharmacy sale not found');

    let usedBreakGlass = false;
    if (actor) {
      const ownDocId = await getDoctorIdForUser(this.prisma, actor.id);
      const owns =
        !!ownDocId && sale.prescription?.consultation?.doctorId === ownDocId;
      usedBreakGlass = await assertDoctorRecordAccess(
        this.prisma,
        this.audit,
        actor,
        owns,
        'pharmacy_sale',
        sale.id,
      );
      await this.audit.log({
        userId: actor.id,
        action: 'PDF_SALE_INVOICE_VIEW',
        entityType: 'pharmacy_sale',
        entityId: sale.id,
        metadata: { breakGlass: usedBreakGlass },
      });
    }

    const buffer = await this.pdf.generateInvoicePdf({
      invoiceNumber: sale.saleNumber,
      invoiceType: 'PHARMACY',
      issuedAt: sale.soldAt,
      subtotal: sale.subtotal,
      discount: sale.discount,
      taxAmount: sale.taxAmount,
      totalAmount: sale.totalAmount,
      paidAmount: sale.totalAmount,
      status: sale.status,
      patient: sale.patient ?? {
        patientCode: 'WALK-IN',
        firstName: sale.customerName || 'Walk-in',
        lastName: 'Customer',
        phone: '-',
      },
      items: sale.items.map((i) => ({
        description: `${i.medicine.brandName} (${i.medicine.code})`,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        lineTotal: i.lineTotal,
      })),
    });

    return { buffer, filename: `${sale.saleNumber}_invoice.pdf` };
  }

  async updateMedicine(
    id: string,
    input: {
      code?: string;
      genericName?: string;
      brandName?: string;
      category?: string;
      manufacturer?: string;
      strength?: string;
      dosageForm?: string;
      reorderLevel?: number;
      taxPercent?: number;
      baseUnit?: string;
      packName?: string;
      packSize?: number;
      unitPrice?: number | null;
      packPrice?: number | null;
    },
    actorId: string,
  ) {
    const med = await this.prisma.medicine.findUnique({ where: { id } });
    if (!med) throw new NotFoundException('Medicine not found');

    const packSize = input.packSize ?? med.packSize;
    let packPrice = input.packPrice ?? med.packPrice;

    // Auto-calculate pack price if unit price provided and pack size > 0
    if (input.unitPrice !== undefined && input.unitPrice !== null && packSize > 0) {
      if (input.packPrice === undefined || input.packPrice === null) {
        packPrice = input.unitPrice * packSize;
      }
    }

    const updated = await this.prisma.medicine.update({
      where: { id },
      data: {
        code: input.code?.toUpperCase(),
        genericName: input.genericName,
        brandName: input.brandName,
        category: input.category,
        manufacturer: input.manufacturer,
        strength: input.strength,
        dosageForm: input.dosageForm,
        reorderLevel: input.reorderLevel,
        taxPercent: input.taxPercent,
        baseUnit: input.baseUnit,
        packName: input.packName,
        packSize,
        unitPrice: input.unitPrice,
        packPrice,
      },
    });

    await this.audit.log({ userId: actorId, action: 'MEDICINE_UPDATED', entityType: 'medicine', entityId: updated.id });
    return updated;
  }
}
