import { Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { z } from 'zod';
import { LaboratoryService } from './laboratory.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

const createCategorySchema = z.object({
  code: z.string().min(2).max(30),
  name: z.string().min(2).max(100),
  description: z.string().optional(),
});

const updateCategorySchema = z.object({
  name: z.string().min(2).max(100).optional(),
  description: z.string().optional(),
});

const labTestParameterInputSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(120),
  unit: z.string().max(40).nullish(),
  referenceRange: z.string().max(120).nullish(),
  normalMin: z.coerce.number().nullish(),
  normalMax: z.coerce.number().nullish(),
  displayOrder: z.coerce.number().int().min(0).optional(),
});

const updateTestSchema = z.object({
  name: z.string().min(2).max(150).optional(),
  code: z.string().min(2).max(30).optional(),
  categoryId: z.string().uuid().optional(),
  description: z.string().max(2000).nullish(),
  price: z.coerce.number().min(0).optional(),
  sampleType: z.string().min(2).max(60).optional(),
  isActive: z.boolean().optional(),
  parameters: z.array(labTestParameterInputSchema).min(1).max(100).optional(),
});

const createTestSchema = z.object({
  categoryId: z.string().uuid(),
  code: z.string().min(2).max(30),
  name: z.string().min(2).max(150),
  sampleType: z.string().min(2).max(60),
  price: z.coerce.number().min(0),
  description: z.string().optional(),
  parameters: z.array(
    z.object({
      name: z.string().min(1).max(120),
      unit: z.string().max(40).nullish(),
      referenceRange: z.string().max(120).nullish(),
      normalMin: z.coerce.number().nullish(),
      normalMax: z.coerce.number().nullish(),
      displayOrder: z.coerce.number().int().min(0).optional(),
    }),
  ).min(1).max(100),
});

const createOrderSchema = z.object({
  patientId: z.string().uuid(),
  encounterId: z.string().uuid().optional(),
  doctorId: z.string().uuid().optional(),
  priority: z.enum(['ROUTINE', 'URGENT', 'STAT']).optional(),
  clinicalNote: z.string().optional(),
  testIds: z.array(z.string().uuid()).min(1),
});

const createWalkInOrderSchema = z.object({
  firstName: z.string().min(1).max(80),
  lastName: z.string().min(1).max(80),
  ageYears: z.coerce.number().int().min(0).max(130).optional(),
  gender: z.enum(['Male', 'Female', 'Other']),
  phone: z.string().min(5).max(30),
  address: z.string().max(500).optional(),
  clinicalNote: z.string().max(1000).optional(),
  priority: z.enum(['ROUTINE', 'URGENT', 'STAT']).optional(),
  testIds: z.array(z.string().uuid()).min(1),
  testPrices: z.array(z.coerce.number().min(0)).optional(),
  paymentMethodCode: z.enum(['CASH', 'UPI']).nullish(),
  paymentAmount: z.coerce.number().positive().optional(),
  referenceNo: z.string().max(80).optional(),
});

const createCustomInvoiceSchema = z.object({
  items: z.array(
    z.object({
      labOrderItemId: z.string().uuid(),
      customPrice: z.coerce.number().min(0),
    }),
  ).min(1),
  discount: z.coerce.number().min(0).optional(),
  taxPercent: z.coerce.number().min(0).max(100).optional(),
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
  version: z.coerce.number().int().min(1).optional(),
});

const enterOrderResultsSchema = z.object({
  submit: z.boolean().optional(),
  verify: z.boolean().optional(),
  items: z
    .array(
      z.object({
        labOrderItemId: z.string().uuid(),
        technicianNotes: z.string().optional(),
        parameters: z.array(z.object({ labTestParameterId: z.string().uuid(), value: z.string().min(1) })).min(1),
      }),
    )
    .min(1),
});

const recordLabPaymentSchema = z.object({
  paymentMethodId: z.string().uuid(),
  amount: z.coerce.number().positive(),
  referenceNo: z.string().max(80).optional(),
  notes: z.string().max(500).optional(),
});

@Controller('laboratory')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class LaboratoryController {
  constructor(private readonly labService: LaboratoryService) {}

  private assertLabStaff(actor: AuthenticatedUser) {
    const lab = actor.roles.includes('LAB_TECHNICIAN') || actor.roles.includes('LAB_ADMIN');
    if (!lab) throw new ForbiddenException('Only authorized laboratory staff can perform this operation');
  }

  private assertLabFinance(actor: AuthenticatedUser) {
    if (!actor.roles.includes('LAB_ADMIN') && !actor.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('Only laboratory administrators can view lab collections');
    }
  }

  @Get('categories')
  @RequirePermissions('lab:catalog_read')
  async listCategories() {
    return this.labService.listCategories();
  }

  @Post('categories')
  @RequirePermissions('lab:catalog_write')
  async createCategory(
    @Body(new ZodValidationPipe(createCategorySchema)) body: z.infer<typeof createCategorySchema>,
  ) {
    return this.labService.createCategory(body);
  }

  @Patch('categories/:id')
  @RequirePermissions('lab:catalog_write')
  async updateCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateCategorySchema)) body: z.infer<typeof updateCategorySchema>,
  ) {
    return this.labService.updateCategory(id, body);
  }

  @Patch('tests/:id')
  @RequirePermissions('lab:catalog_write')
  async updateTest(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateTestSchema)) body: z.infer<typeof updateTestSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.labService.updateTest(id, body, actor.id);
  }

  @Get('tests')
  @RequirePermissions('lab:catalog_read')
  async listTests(@Query('search') search?: string) {
    return this.labService.listTests(search);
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
    @Query('take') take?: string,
    @Query('skip') skip?: string,
  ) {
    return this.labService.listOrders(status, actor, {
      take: take ? Number(take) : undefined,
      skip: skip ? Number(skip) : undefined,
    });
  }

  @Get('orders/counts')
  @RequirePermissions('lab:catalog_read')
  async listOrderCounts(@CurrentUser() actor: AuthenticatedUser) {
    return this.labService.listOrderCounts(actor);
  }

  @Get('worklist')
  @RequirePermissions('lab:catalog_read')
  async getWorklist(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('take') take?: string,
    @Query('skip') skip?: string,
  ) {
    return this.labService.getWorklist(actor, {
      take: take ? Number(take) : undefined,
      skip: skip ? Number(skip) : undefined,
    });
  }

  @Get('orders/:id')
  @RequirePermissions('lab:catalog_read')
  async getOrderDetail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.labService.getOrderDetail(id, actor);
  }

  @Get('finance/summary')
  @RequirePermissions('billing:read')
  async financeSummary(@Query('from') from?: string, @Query('to') to?: string) {
    return this.labService.getFinanceSummary(from, to);
  }

  @Get('finance/collections')
  @RequirePermissions('lab:catalog_read')
  async financeCollections(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    this.assertLabFinance(actor);
    return this.labService.getCollectionsReport(from, to);
  }

  @Get('finance/collections.csv')
  @RequirePermissions('lab:catalog_read')
  async financeCollectionsCsv(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Res() res?: Response,
  ) {
    this.assertLabFinance(actor);
    const csv = await this.labService.getCollectionsCsv(from, to);
    res!.setHeader('Content-Type', 'text/csv');
    res!.setHeader('Content-Disposition', 'attachment; filename="lab_collections.csv"');
    res!.send(csv);
  }

  @Get('finance/patient-wise')
  @RequirePermissions('billing:read')
  async financePatientWise(@Query('from') from?: string, @Query('to') to?: string) {
    return this.labService.getPatientWiseReport(from, to);
  }

  @Get('finance/patient-wise.csv')
  @RequirePermissions('billing:read')
  async financePatientWiseCsv(@Query('from') from?: string, @Query('to') to?: string, @Res() res?: Response) {
    const csv = await this.labService.getPatientWiseCsv(from, to);
    res!.setHeader('Content-Type', 'text/csv');
    res!.setHeader('Content-Disposition', 'attachment; filename="lab_patient_wise.csv"');
    res!.send(csv);
  }

  @Get('finance/orders.csv')
  @RequirePermissions('billing:read')
  async financeOrdersCsv(@Query('from') from?: string, @Query('to') to?: string, @Res() res?: Response) {
    const csv = await this.labService.getFinanceOrdersCsv(from, to);
    res!.setHeader('Content-Type', 'text/csv');
    res!.setHeader('Content-Disposition', 'attachment; filename="lab_orders.csv"');
    res!.send(csv);
  }

  @Get('finance/test-wise.csv')
  @RequirePermissions('billing:read')
  async financeTestWiseCsv(@Query('from') from?: string, @Query('to') to?: string, @Res() res?: Response) {
    const csv = await this.labService.getFinanceTestWiseCsv(from, to);
    res!.setHeader('Content-Type', 'text/csv');
    res!.setHeader('Content-Disposition', 'attachment; filename="lab_test_wise.csv"');
    res!.send(csv);
  }

  @Get('finance/invoices.csv')
  @RequirePermissions('billing:read')
  async financeInvoicesCsv(@Query('from') from?: string, @Query('to') to?: string, @Res() res?: Response) {
    const csv = await this.labService.getFinanceInvoicesCsv(from, to);
    res!.setHeader('Content-Type', 'text/csv');
    res!.setHeader('Content-Disposition', 'attachment; filename="lab_invoices.csv"');
    res!.send(csv);
  }

  @Patch('orders/:id/cancel')
  @RequirePermissions('lab:order_create')
  async cancelOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    this.assertLabStaff(actor);
    return this.labService.cancelOrder(id, actor.id, req.ip);
  }

  @Post('orders')
  @RequirePermissions('lab:order_create')
  async createOrder(
    @Body(new ZodValidationPipe(createOrderSchema)) body: z.infer<typeof createOrderSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    this.assertLabStaff(actor);
    return this.labService.createOrder(body, actor.id, req.ip);
  }

  @Post('walk-in-orders')
  @RequirePermissions('lab:order_create')
  async createWalkInOrder(
    @Body(new ZodValidationPipe(createWalkInOrderSchema)) body: z.infer<typeof createWalkInOrderSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    this.assertLabStaff(actor);
    return this.labService.createWalkInOrder(body, actor.id, req.ip);
  }

  @Post('samples')
  @RequirePermissions('lab:sample_manage')
  async collectSample(
    @Body(new ZodValidationPipe(collectSampleSchema)) body: z.infer<typeof collectSampleSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    this.assertLabStaff(actor);
    return this.labService.collectSample(body.labOrderId, body.sampleType, actor.id, req.ip);
  }

  @Patch('samples/:id/status')
  @RequirePermissions('lab:sample_manage')
  async updateSampleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(sampleStatusSchema)) body: z.infer<typeof sampleStatusSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    this.assertLabStaff(actor);
    return this.labService.updateSampleStatus(id, body.status, body.rejectionReason, actor.id);
  }

  @Post('results')
  @RequirePermissions('lab:result_enter')
  async enterResults(
    @Body(new ZodValidationPipe(enterResultSchema)) body: z.infer<typeof enterResultSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    this.assertLabStaff(actor);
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
    this.assertLabStaff(actor);
    return this.labService.verifyResult(id, body.decision, body.comments, actor, req.ip);
  }

  @Post('orders/:id/results')
  @RequirePermissions('lab:result_enter')
  async enterOrderResults(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(enterOrderResultsSchema)) body: z.infer<typeof enterOrderResultsSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    this.assertLabStaff(actor);
    return this.labService.enterOrderResults({ orderId: id, ...body }, actor, req.ip);
  }

  @Post('orders/:id/verify')
  @RequirePermissions('lab:result_verify')
  async verifyOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(verifySchema)) body: z.infer<typeof verifySchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    this.assertLabStaff(actor);
    return this.labService.verifyOrder(id, body.decision, body.comments, actor, req.ip, body.version);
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

  @Post('orders/:id/invoice/custom')
  @RequirePermissions('lab:order_create')
  async createCustomInvoice(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(createCustomInvoiceSchema)) body: z.infer<typeof createCustomInvoiceSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    this.assertLabStaff(actor);
    return this.labService.createInvoiceWithCustomPrices(id, body, actor.id, req.ip);
  }

  @Post('orders/:id/payment')
  @RequirePermissions('billing:write')
  async recordLabPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(recordLabPaymentSchema)) body: z.infer<typeof recordLabPaymentSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    this.assertLabStaff(actor);
    return this.labService.recordLabPayment(id, body, actor.id, req.ip);
  }
}

registerOpenApiRoute({ method: 'get', path: '/laboratory/categories', summary: 'List lab categories', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'post', path: '/laboratory/categories', summary: 'Create lab category', tags: ['Laboratory'], requestSchema: createCategorySchema });
registerOpenApiRoute({ method: 'patch', path: '/laboratory/categories/:id', summary: 'Update lab category', tags: ['Laboratory'], requestSchema: updateCategorySchema });
registerOpenApiRoute({ method: 'patch', path: '/laboratory/tests/:id', summary: 'Update lab test', tags: ['Laboratory'], requestSchema: updateTestSchema });
registerOpenApiRoute({ method: 'get', path: '/laboratory/tests', summary: 'List lab tests (catalog)', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'post', path: '/laboratory/tests', summary: 'Create lab test with parameters', tags: ['Laboratory'], requestSchema: createTestSchema });
registerOpenApiRoute({ method: 'get', path: '/laboratory/orders', summary: 'List lab orders (doctor-scoped, PHI-audited)', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'get', path: '/laboratory/orders/counts', summary: 'Lab order status counts', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'get', path: '/laboratory/worklist', summary: 'Lab worklist', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'get', path: '/laboratory/orders/:id', summary: 'Lab order detail (PHI-audited)', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'get', path: '/laboratory/finance/summary', summary: 'Lab finance summary', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'get', path: '/laboratory/finance/collections', summary: 'Lab collections by payment method (Cash/UPI)', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'get', path: '/laboratory/finance/collections.csv', summary: 'Lab collections ledger (CSV)', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'get', path: '/laboratory/finance/patient-wise', summary: 'Lab finance by patient', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'get', path: '/laboratory/finance/patient-wise.csv', summary: 'Lab finance by patient (CSV)', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'get', path: '/laboratory/finance/orders.csv', summary: 'Lab orders finance (CSV)', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'get', path: '/laboratory/finance/test-wise.csv', summary: 'Lab finance by test (CSV)', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'get', path: '/laboratory/finance/invoices.csv', summary: 'Lab invoices (CSV)', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'patch', path: '/laboratory/orders/:id/cancel', summary: 'Cancel lab order', tags: ['Laboratory'] });
registerOpenApiRoute({ method: 'post', path: '/laboratory/orders', summary: 'Create lab order', tags: ['Laboratory'], requestSchema: createOrderSchema });
registerOpenApiRoute({ method: 'post', path: '/laboratory/walk-in-orders', summary: 'Create walk-in lab order with manual customer details', tags: ['Laboratory'], requestSchema: createWalkInOrderSchema });
registerOpenApiRoute({ method: 'post', path: '/laboratory/orders/:id/invoice/custom', summary: 'Create lab invoice with custom prices', tags: ['Laboratory'], requestSchema: createCustomInvoiceSchema });
registerOpenApiRoute({ method: 'post', path: '/laboratory/orders/:id/payment', summary: 'Record lab payment against an order invoice', tags: ['Laboratory'], requestSchema: recordLabPaymentSchema });
registerOpenApiRoute({ method: 'post', path: '/laboratory/samples', summary: 'Collect sample', tags: ['Laboratory'], requestSchema: collectSampleSchema });
registerOpenApiRoute({ method: 'patch', path: '/laboratory/samples/:id/status', summary: 'Update sample status', tags: ['Laboratory'], requestSchema: sampleStatusSchema });
registerOpenApiRoute({ method: 'post', path: '/laboratory/results', summary: 'Enter result for an order item (new version)', tags: ['Laboratory'], requestSchema: enterResultSchema });
registerOpenApiRoute({ method: 'post', path: '/laboratory/results/:id/verify', summary: 'Verify/reject a result', tags: ['Laboratory'], requestSchema: verifySchema });
registerOpenApiRoute({ method: 'post', path: '/laboratory/orders/:id/results', summary: 'Enter results for all order items', tags: ['Laboratory'], requestSchema: enterOrderResultsSchema });
registerOpenApiRoute({ method: 'post', path: '/laboratory/orders/:id/verify', summary: 'Verify/reject whole order', tags: ['Laboratory'], requestSchema: verifySchema });
registerOpenApiRoute({ method: 'get', path: '/laboratory/orders/:id/report.pdf', summary: 'Lab report PDF (IDOR-guarded)', tags: ['Laboratory'] });
