import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { z } from 'zod';
import { LaboratoryService } from './laboratory.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

const createTestSchema = z.object({
  categoryId: z.string().uuid(),
  code: z.string().min(2).max(30),
  name: z.string().min(2).max(150),
  sampleType: z.string().min(2).max(60),
  price: z.coerce.number().min(0),
  description: z.string().optional(),
  parameters: z.array(
    z.object({
      name: z.string().min(1),
      unit: z.string().optional(),
      referenceRange: z.string().optional(),
      normalMin: z.coerce.number().optional(),
      normalMax: z.coerce.number().optional(),
    }),
  ).min(1),
});

const createOrderSchema = z.object({
  patientId: z.string().uuid(),
  encounterId: z.string().uuid().optional(),
  priority: z.enum(['ROUTINE', 'URGENT', 'STAT']).optional(),
  clinicalNote: z.string().optional(),
  testIds: z.array(z.string().uuid()).min(1),
});

const collectSampleSchema = z.object({
  labOrderId: z.string().uuid(),
  sampleType: z.string().min(2),
});

const sampleStatusSchema = z.object({
  status: z.enum(['COLLECTED', 'PROCESSING', 'REJECTED', 'COMPLETED']),
  rejectionReason: z.string().optional(),
});

const enterResultSchema = z.object({
  labOrderItemId: z.string().uuid(),
  submit: z.boolean().default(true),
  technicianNotes: z.string().optional(),
  parameters: z.array(z.object({ labTestParameterId: z.string().uuid(), value: z.string().min(1) })).min(1),
});

const verifySchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  comments: z.string().optional(),
});

@Controller('laboratory')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class LaboratoryController {
  constructor(private readonly labService: LaboratoryService) {}

  @Get('categories')
  @RequirePermissions('lab:catalog_read')
  async listCategories() {
    return this.labService.listCategories();
  }

  @Get('tests')
  @RequirePermissions('lab:catalog_read')
  async listTests() {
    return this.labService.listTests();
  }

  @Post('tests')
  @RequirePermissions('lab:catalog_write')
  async createTest(
    @Body(new ZodValidationPipe(createTestSchema)) body: z.infer<typeof createTestSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.labService.createTest(body, actor.id);
  }

  @Get('orders')
  @RequirePermissions('lab:catalog_read')
  async listOrders(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('status') status?: string,
  ) {
    return this.labService.listOrders(status, actor);
  }

  @Patch('orders/:id/cancel')
  @RequirePermissions('lab:order_create')
  async cancelOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.labService.cancelOrder(id, actor.id, req.ip);
  }

  @Post('orders')
  @RequirePermissions('lab:order_create')
  async createOrder(
    @Body(new ZodValidationPipe(createOrderSchema)) body: z.infer<typeof createOrderSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.labService.createOrder(body, actor.id, req.ip);
  }

  @Post('samples')
  @RequirePermissions('lab:sample_manage')
  async collectSample(
    @Body(new ZodValidationPipe(collectSampleSchema)) body: z.infer<typeof collectSampleSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.labService.collectSample(body.labOrderId, body.sampleType, actor.id, req.ip);
  }

  @Patch('samples/:id/status')
  @RequirePermissions('lab:sample_manage')
  async updateSampleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(sampleStatusSchema)) body: z.infer<typeof sampleStatusSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.labService.updateSampleStatus(id, body.status, body.rejectionReason, actor.id);
  }

  @Post('results')
  @RequirePermissions('lab:result_enter')
  async enterResults(
    @Body(new ZodValidationPipe(enterResultSchema)) body: z.infer<typeof enterResultSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.labService.enterResults(body, actor.id, req.ip);
  }

  @Post('results/:id/verify')
  @RequirePermissions('lab:result_verify')
  async verifyResult(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(verifySchema)) body: z.infer<typeof verifySchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.labService.verifyResult(id, body.decision, body.comments, actor, req.ip);
  }

  @Get('orders/:id/report.pdf')
  @RequirePermissions('lab:catalog_read')
  async downloadReport(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.labService.getOrderReportPdf(id, actor);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }
}
