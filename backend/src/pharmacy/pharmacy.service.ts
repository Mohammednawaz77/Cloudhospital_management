import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfService } from '../common/pdf/pdf.service';
import { generateCode, nextCode } from '../common/utils/code-generator';

@Injectable()
export class PharmacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pdf: PdfService,
  ) {}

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
    },
    actorId: string,
  ) {
    const med = await this.prisma.medicine.create({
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
        packSize: input.packSize && input.packSize > 0 ? input.packSize : 1,
        unitPrice: input.unitPrice ?? null,
        packPrice: input.packPrice ?? null,
      },
    });
    await this.audit.log({ userId: actorId, action: 'MEDICINE_CREATED', entityType: 'medicine', entityId: med.id });
    return med;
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
      items: Array<{ medicineId: string; quantity: number; unit?: 'base' | 'pack' }>;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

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
          perBasePrice = pack != null ? pack / packSize : Number(med.unitPrice ?? 0);
        } else {
          perBasePrice = Number(med.unitPrice ?? 0);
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
            data: { quantityOnHand: { decrement: takeQty } },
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
          data: { quantityOnHand: { increment: item.quantity } },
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

  async getSaleInvoicePdf(saleId: string): Promise<{ buffer: Buffer; filename: string }> {
    const sale = await this.prisma.pharmacySale.findUnique({
      where: { id: saleId },
      include: {
        patient: true,
        items: { include: { medicine: true } },
      },
    });
    if (!sale) throw new NotFoundException('Pharmacy sale not found');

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
}
