import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, Res, UseGuards, UseInterceptors, Patch } from '@nestjs/common';
import { Request, Response } from 'express';
import { z } from 'zod';
import { PharmacyService } from './pharmacy.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { IdempotencyInterceptor } from '../common/interceptors/idempotency.interceptor';

const createMedSchema = z.object({
  code: z.string().min(2).max(30),
  genericName: z.string().min(2).max(150),
  brandName: z.string().min(2).max(150),
  category: z.string().min(2).max(80),
  manufacturer: z.string().optional(),
  strength: z.string().optional(),
  dosageForm: z.string().min(2).max(60),
  reorderLevel: z.coerce.number().int().min(0).optional(),
  taxPercent: z.coerce.number().min(0).max(100).optional(),
  baseUnit: z.string().min(1).max(30).optional(),
  packName: z.string().min(1).max(30).optional(),
  packSize: z.coerce.number().int().min(1).optional(),
  unitPrice: z.coerce.number().min(0).optional(),
  packPrice: z.coerce.number().min(0).optional(),
  initialStock: z.coerce.number().int().min(0).optional(),
  expiryDate: z.string().optional(),
});

const updateMedSchema = z.object({
  code: z.string().min(2).max(30).optional(),
  genericName: z.string().min(2).max(150).optional(),
  brandName: z.string().min(2).max(150).optional(),
  category: z.string().min(2).max(80).optional(),
  manufacturer: z.string().optional(),
  strength: z.string().optional(),
  dosageForm: z.string().min(2).max(60).optional(),
  reorderLevel: z.coerce.number().int().min(0).optional(),
  taxPercent: z.coerce.number().min(0).max(100).optional(),
  baseUnit: z.string().min(1).max(30).optional(),
  packName: z.string().min(1).max(30).optional(),
  packSize: z.coerce.number().int().min(1).optional(),
  unitPrice: z.coerce.number().min(0).nullable().optional(),
  packPrice: z.coerce.number().min(0).nullable().optional(),
});

const createSaleSchema = z.object({
  patientId: z.string().uuid().optional(),
  prescriptionId: z.string().uuid().optional(),
  customerName: z.string().optional(),
  discount: z.coerce.number().min(0).optional(),
  items: z.array(z.object({ medicineId: z.string().uuid(), quantity: z.coerce.number().int().min(1), unit: z.enum(['base', 'pack']).optional() })).min(1),
});

const returnSaleSchema = z.object({
  reason: z.string().min(2),
});

const addStockSchema = z.object({
  medicineId: z.string().uuid(),
  quantity: z.coerce.number().int().min(1),
  batchNumber: z.string().optional(),
  expiryDate: z.string().optional(),
});

@Controller('pharmacy')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class PharmacyController {
  constructor(private readonly pharmacyService: PharmacyService) {}

  @Get('medicines')
  @RequirePermissions('pharmacy:read')
  async listMedicines(@Query('search') search?: string) {
    return this.pharmacyService.listMedicines(search);
  }

  @Post('medicines')
  @RequirePermissions('pharmacy:sell')
  async createMedicine(
    @Body(new ZodValidationPipe(createMedSchema)) body: z.infer<typeof createMedSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.pharmacyService.createMedicine(body, actor.id);
  }

  @Get('stock')
  @RequirePermissions('pharmacy:read')
  async listStock() {
    return this.pharmacyService.listStock();
  }

  @Post('stock')
  @RequirePermissions('pharmacy:sell')
  async addStock(
    @Body(new ZodValidationPipe(addStockSchema)) body: z.infer<typeof addStockSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.pharmacyService.addStock(body, actor.id, req.ip);
  }

  @Get('prescriptions')
  @RequirePermissions('pharmacy:read')
  async listPrescriptions() {
    return this.pharmacyService.listActivePrescriptions();
  }

  @Get('sales')
  @RequirePermissions('pharmacy:read')
  async listSales() {
    return this.pharmacyService.listSales();
  }

  @Post('sales')
  @RequirePermissions('pharmacy:sell')
  @UseInterceptors(IdempotencyInterceptor)
  async createSale(
    @Body(new ZodValidationPipe(createSaleSchema)) body: z.infer<typeof createSaleSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.pharmacyService.createSale(body, actor.id, req.ip);
  }

  @Post('sales/:id/return')
  @RequirePermissions('pharmacy:sell')
  async returnSale(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(returnSaleSchema)) body: z.infer<typeof returnSaleSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.pharmacyService.returnSale(id, body.reason, actor.id, req.ip);
  }

  @Get('sales/:id/invoice.pdf')
  @RequirePermissions('pharmacy:read')
  async downloadInvoice(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthenticatedUser, @Res() res: Response) {
    const { buffer, filename } = await this.pharmacyService.getSaleInvoicePdf(id, actor);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Patch('medicines/:id')
  @RequirePermissions('pharmacy:sell')
  async updateMedicine(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateMedSchema)) body: z.infer<typeof updateMedSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.pharmacyService.updateMedicine(id, body, actor.id);
  }
}