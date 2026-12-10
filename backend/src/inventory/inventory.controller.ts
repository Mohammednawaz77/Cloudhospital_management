import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { z } from 'zod';
import { InventoryService } from './inventory.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

const supplierSchema = z.object({
  code: z.string().min(2).max(30),
  name: z.string().min(2).max(150),
  contactPerson: z.string().optional(),
  phone: z.string().min(5).max(30),
  email: z.string().email().optional().or(z.literal('')),
  address: z.string().optional(),
  gstNumber: z.string().optional(),
});

const purchaseSchema = z.object({
  supplierId: z.string().uuid(),
  invoiceRef: z.string().optional(),
  notes: z.string().optional(),
  items: z
    .array(
      z.object({
        medicineId: z.string().uuid(),
        batchNumber: z.string().min(1),
        expiryDate: z.string(),
        quantity: z.coerce.number().int().min(1),
        purchasePrice: z.coerce.number().min(0),
        sellingPrice: z.coerce.number().min(0),
        taxPercent: z.coerce.number().min(0).max(100).optional(),
      }),
    )
    .min(1),
});

const adjustSchema = z.object({
  batchId: z.string().uuid(),
  quantityDelta: z.coerce.number().int(),
  reason: z.string().min(2),
});

@Controller('inventory')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('suppliers')
  @RequirePermissions('inventory:read')
  async listSuppliers() {
    return this.inventoryService.listSuppliers();
  }

  @Post('suppliers')
  @RequirePermissions('suppliers:manage')
  async createSupplier(
    @Body(new ZodValidationPipe(supplierSchema)) body: z.infer<typeof supplierSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.inventoryService.createSupplier(body, actor.id);
  }

  @Get('batches')
  @RequirePermissions('inventory:read')
  async listBatches() {
    return this.inventoryService.listBatches();
  }

  @Get('movements')
  @RequirePermissions('inventory:read')
  async listMovements() {
    return this.inventoryService.listMovements();
  }

  @Get('adjustments')
  @RequirePermissions('inventory:read')
  async listAdjustments() {
    return this.inventoryService.listAdjustments();
  }

  @Get('purchases')
  @RequirePermissions('inventory:read')
  async listPurchases() {
    return this.inventoryService.listPurchaseOrders();
  }

  @Post('purchases')
  @RequirePermissions('inventory:write')
  async receivePurchase(
    @Body(new ZodValidationPipe(purchaseSchema)) body: z.infer<typeof purchaseSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.inventoryService.receivePurchase(body, actor.id, req.ip);
  }

  @Post('adjustments')
  @RequirePermissions('inventory:write')
  async adjustStock(
    @Body(new ZodValidationPipe(adjustSchema)) body: z.infer<typeof adjustSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.inventoryService.adjustStock(body, actor.id, req.ip);
  }
}

registerOpenApiRoute({ method: 'get', path: '/inventory/suppliers', summary: 'List suppliers', tags: ['Inventory'] });
registerOpenApiRoute({ method: 'post', path: '/inventory/suppliers', summary: 'Create supplier', tags: ['Inventory'], requestSchema: supplierSchema });
registerOpenApiRoute({ method: 'get', path: '/inventory/batches', summary: 'List medicine batches', tags: ['Inventory'] });
registerOpenApiRoute({ method: 'get', path: '/inventory/movements', summary: 'Stock movement ledger', tags: ['Inventory'] });
registerOpenApiRoute({ method: 'get', path: '/inventory/adjustments', summary: 'List stock adjustments', tags: ['Inventory'] });
registerOpenApiRoute({ method: 'get', path: '/inventory/purchases', summary: 'List purchase orders', tags: ['Inventory'] });
registerOpenApiRoute({ method: 'post', path: '/inventory/purchases', summary: 'Receive purchase into stock', tags: ['Inventory'], requestSchema: purchaseSchema });
registerOpenApiRoute({ method: 'post', path: '/inventory/adjustments', summary: 'Adjust batch quantity (reason required)', tags: ['Inventory'], requestSchema: adjustSchema });
