import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { generateCode } from '../common/utils/code-generator';

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listSuppliers() {
    return this.prisma.supplier.findMany({
      where: { deletedAt: null },
      orderBy: { name: 'asc' },
      include: { purchaseOrders: { select: { id: true, poNumber: true, totalAmount: true, status: true } } },
    });
  }

  async createSupplier(
    input: { code: string; name: string; contactPerson?: string; phone: string; email?: string; address?: string; gstNumber?: string },
    actorId: string,
  ) {
    const sup = await this.prisma.supplier.create({
      data: {
        code: input.code.toUpperCase(),
        name: input.name,
        contactPerson: input.contactPerson || null,
        phone: input.phone,
        email: input.email || null,
        address: input.address || null,
        gstNumber: input.gstNumber || null,
      },
    });
    await this.audit.log({ userId: actorId, action: 'SUPPLIER_CREATED', entityType: 'supplier', entityId: sup.id });
    return sup;
  }

  async listBatches() {
    return this.prisma.medicineBatch.findMany({
      orderBy: [{ expiryDate: 'asc' }],
      include: { medicine: { select: { id: true, code: true, brandName: true, genericName: true, reorderLevel: true } } },
    });
  }

  async listMovements() {
    return this.prisma.stockMovement.findMany({
      orderBy: { createdAt: 'desc' },
      take: 150,
      include: {
        medicine: { select: { code: true, brandName: true, genericName: true } },
        batch: { select: { batchNumber: true, expiryDate: true } },
      },
    });
  }

  async listAdjustments() {
    return this.prisma.stockAdjustment.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        medicine: { select: { code: true, brandName: true, genericName: true } },
        batch: { select: { batchNumber: true, expiryDate: true } },
      },
    });
  }

  async listPurchaseOrders() {
    return this.prisma.purchaseOrder.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        supplier: { select: { id: true, name: true, code: true } },
        items: { include: { medicine: { select: { brandName: true, code: true } } } },
      },
    });
  }

  async receivePurchase(
    input: {
      supplierId: string;
      invoiceRef?: string;
      notes?: string;
      items: Array<{
        medicineId: string;
        batchNumber: string;
        expiryDate: string;
        quantity: number;
        purchasePrice: number;
        sellingPrice: number;
        taxPercent?: number;
      }>;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const totalAmount = input.items.reduce(
      (sum, item) => sum + item.quantity * item.purchasePrice,
      0,
    );

    const po = await this.prisma.$transaction(async (tx) => {
      const order = await tx.purchaseOrder.create({
        data: {
          poNumber: generateCode('PO'),
          supplierId: input.supplierId,
          status: 'RECEIVED',
          orderedAt: new Date(),
          receivedAt: new Date(),
          totalAmount,
          invoiceRef: input.invoiceRef || null,
          notes: input.notes || null,
          createdById: actorId,
          items: {
            create: input.items.map((i) => ({
              medicineId: i.medicineId,
              batchNumber: i.batchNumber,
              expiryDate: new Date(i.expiryDate),
              quantity: i.quantity,
              purchasePrice: i.purchasePrice,
              sellingPrice: i.sellingPrice,
              taxPercent: i.taxPercent ?? 0,
            })),
          },
        },
      });

      for (const item of input.items) {
        const existingBatch = await tx.medicineBatch.findUnique({
          where: { medicineId_batchNumber: { medicineId: item.medicineId, batchNumber: item.batchNumber } },
        });

        let batchId: string;
        let newBalance: number;

        if (existingBatch) {
          const updatedBatch = await tx.medicineBatch.update({
            where: { id: existingBatch.id },
            data: {
              quantityOnHand: { increment: item.quantity },
              purchasePrice: item.purchasePrice,
              sellingPrice: item.sellingPrice,
            },
          });
          batchId = updatedBatch.id;
          newBalance = updatedBatch.quantityOnHand;
        } else {
          const createdBatch = await tx.medicineBatch.create({
            data: {
              medicineId: item.medicineId,
              batchNumber: item.batchNumber,
              expiryDate: new Date(item.expiryDate),
              purchasePrice: item.purchasePrice,
              sellingPrice: item.sellingPrice,
              quantityOnHand: item.quantity,
            },
          });
          batchId = createdBatch.id;
          newBalance = createdBatch.quantityOnHand;
        }

        await tx.stockMovement.create({
          data: {
            medicineId: item.medicineId,
            batchId,
            movementType: 'PURCHASE',
            quantityDelta: item.quantity,
            balanceAfter: newBalance,
            referenceType: 'PURCHASE_ORDER',
            referenceId: order.id,
            performedById: actorId,
            notes: `Received PO ${order.poNumber}`,
          },
        });
      }

      return order;
    });

    await this.audit.log({
      userId: actorId,
      action: 'PURCHASE_RECEIVED',
      entityType: 'purchase_order',
      entityId: po.id,
      ipAddress,
    });
    return po;
  }

  async adjustStock(
    input: { batchId: string; quantityDelta: number; reason: string },
    actorId: string,
    ipAddress?: string,
  ) {
    if (input.quantityDelta === 0) throw new BadRequestException('Quantity delta cannot be zero');

    const result = await this.prisma.$transaction(async (tx) => {
      const batch = await tx.medicineBatch.findUnique({ where: { id: input.batchId } });
      if (!batch) throw new NotFoundException('Medicine batch not found');

      const nextQty = batch.quantityOnHand + input.quantityDelta;
      if (nextQty < 0) {
        throw new BadRequestException('Insufficient batch stock for negative adjustment');
      }

      await tx.medicineBatch.update({
        where: { id: batch.id },
        data: { quantityOnHand: nextQty },
      });

      const adj = await tx.stockAdjustment.create({
        data: {
          medicineId: batch.medicineId,
          batchId: batch.id,
          quantityDelta: input.quantityDelta,
          reason: input.reason,
          approvedById: actorId,
        },
      });

      await tx.stockMovement.create({
        data: {
          medicineId: batch.medicineId,
          batchId: batch.id,
          movementType: input.quantityDelta > 0 ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT',
          quantityDelta: input.quantityDelta,
          balanceAfter: nextQty,
          referenceType: 'STOCK_ADJUSTMENT',
          referenceId: adj.id,
          performedById: actorId,
          notes: input.reason,
        },
      });

      return adj;
    });

    await this.audit.log({
      userId: actorId,
      action: 'STOCK_ADJUSTED',
      entityType: 'stock_adjustment',
      entityId: result.id,
      ipAddress,
    });
    return result;
  }
}
