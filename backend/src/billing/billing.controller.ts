import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { z } from 'zod';
import { BillingService } from './billing.service';
import { PdfService } from '../common/pdf/pdf.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { IdempotencyInterceptor } from '../common/interceptors/idempotency.interceptor';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

const createInvoiceSchema = z.object({
  patientId: z.string().uuid(),
  encounterId: z.string().uuid().optional(),
  invoiceType: z.enum(['OPD', 'IPD', 'LAB', 'PHARMACY']),
  discount: z.coerce.number().min(0).optional(),
  taxPercent: z.coerce.number().min(0).max(100).optional(),
  issuedAt: z.string().optional(),
  items: z.array(
    z.object({
      description: z.string().min(1),
      itemType: z.string().min(1),
      quantity: z.coerce.number().int().min(1),
      unitPrice: z.coerce.number().min(0),
    }),
  ).min(1),
});

const paymentSchema = z.object({
  invoiceId: z.string().uuid(),
  paymentMethodId: z.string().uuid(),
  amount: z.coerce.number().positive(),
  referenceNo: z.string().optional(),
  notes: z.string().optional(),
  version: z.coerce.number().int().min(1).optional(),
});

const refundSchema = z.object({
  invoiceId: z.string().uuid(),
  amount: z.coerce.number().positive(),
  reason: z.string().min(2),
  version: z.coerce.number().int().min(1).optional(),
});

const voidSchema = z.object({
  reason: z.string().min(2),
});

const expenseSchema = z.object({
  category: z.string().min(2),
  description: z.string().min(2),
  amount: z.coerce.number().positive(),
  incurredAt: z.string(),
});

const labInvoiceSchema = z.object({
  patientId: z.string().uuid(),
  items: z.array(
    z.object({
      description: z.string().min(1).max(200),
      quantity: z.coerce.number().int().min(1),
      unitPrice: z.coerce.number().min(0),
    }),
  ).min(1),
  discount: z.coerce.number().min(0).optional(),
  taxPercent: z.coerce.number().min(0).max(100).optional(),
  paymentMethodId: z.string().uuid().optional(),
  amountPaid: z.coerce.number().min(0).optional(),
  referenceNo: z.string().max(80).optional(),
  notes: z.string().max(500).optional(),
});

const creditNoteSchema = z.object({
  amount: z.coerce.number().positive(),
  reason: z.string().min(2).max(500),
  version: z.coerce.number().int().min(1).optional(),
});

@Controller('billing')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class BillingController {
  constructor(private readonly billingService: BillingService, private readonly pdf: PdfService) {}

  @Get('payment-methods')
  @RequirePermissions('billing:read')
  async listPaymentMethods() {
    return this.billingService.listPaymentMethods();
  }

  @Get('invoices')
  @RequirePermissions('billing:read')
  async listInvoices(@Query('status') status?: string, @Query('patientId') patientId?: string) {
    return this.billingService.listInvoices(status, patientId);
  }

  @Get('invoices/search')
  @RequirePermissions('billing:read')
  async searchInvoices(
    @Query('status') status?: string,
    @Query('patientId') patientId?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.billingService.listInvoicesPage({
      status,
      patientId,
      search,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @Post('invoices')
  @RequirePermissions('billing:write')
  @UseInterceptors(IdempotencyInterceptor)
  async createInvoice(
    @Body(new ZodValidationPipe(createInvoiceSchema)) body: z.infer<typeof createInvoiceSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.billingService.createInvoice(body, actor, req.ip);
  }

  @Post('lab-orders/:id/invoice')
  @RequirePermissions('billing:write')
  @UseInterceptors(IdempotencyInterceptor)
  async invoiceLabOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.billingService.createInvoiceFromLabOrder(id, actor.id, req.ip);
  }

  @Post('lab-invoices')
  @RequirePermissions('billing:write')
  @UseInterceptors(IdempotencyInterceptor)
  async createLabInvoice(
    @Body(new ZodValidationPipe(labInvoiceSchema)) body: z.infer<typeof labInvoiceSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.billingService.createLabInvoice(body, actor, req.ip);
  }

  @Post('invoices/:id/credit-note')
  @RequirePermissions('billing:refund')
  @UseInterceptors(IdempotencyInterceptor)
  async createCreditNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(creditNoteSchema)) body: z.infer<typeof creditNoteSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.billingService.createCreditNote({ ...body, invoiceId: id }, actor.id, req.ip);
  }

  @Post('invoices/:id/void')
  @RequirePermissions('billing:refund')
  async voidInvoice(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(voidSchema)) body: z.infer<typeof voidSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.billingService.voidInvoice(id, body.reason, actor.id, req.ip);
  }

  @Post('payments')
  @RequirePermissions('billing:write')
  @UseInterceptors(IdempotencyInterceptor)
  async recordPayment(
    @Body(new ZodValidationPipe(paymentSchema)) body: z.infer<typeof paymentSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.billingService.recordPayment(body, actor.id, req.ip);
  }

  @Post('refunds')
  @RequirePermissions('billing:refund')
  @UseInterceptors(IdempotencyInterceptor)
  async recordRefund(
    @Body(new ZodValidationPipe(refundSchema)) body: z.infer<typeof refundSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.billingService.recordRefund(body, actor.id, req.ip);
  }

  @Get('expenses')
  @RequirePermissions('accounts:manage')
  async listExpenses() {
    return this.billingService.listExpenses();
  }

  @Post('expenses')
  @RequirePermissions('accounts:manage')
  async createExpense(
    @Body(new ZodValidationPipe(expenseSchema)) body: z.infer<typeof expenseSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.billingService.createExpense(body, actor.id);
  }

  @Get('invoices/:id/print')
  @RequirePermissions('billing:read')
  async printInvoice(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('duplicate') duplicate: string | undefined,
    @Res() res: Response,
  ) {
    const inv = await this.billingService.getInvoicePrintData(id);
    if (!inv) throw new NotFoundException('Invoice not found');
    const isDuplicate = duplicate === 'true' || duplicate === '1';
    const html = await this.pdf.generateInvoiceHtml({ ...inv, duplicate: isDuplicate });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @Get('invoices/:id/pdf')
  @RequirePermissions('billing:read')
  async downloadInvoicePdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Res() res: Response,
    @Query('duplicate') duplicate?: string,
  ) {
    const isDuplicate = duplicate === 'true' || duplicate === '1';
    const { buffer, filename } = await this.billingService.getInvoicePdf(id, actor, isDuplicate);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Get('payments/:id/receipt.pdf')
  @RequirePermissions('billing:read')
  async downloadReceiptPdf(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthenticatedUser, @Res() res: Response) {
    const { buffer, filename } = await this.billingService.getReceiptPdf(id, actor);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }
}

registerOpenApiRoute({ method: 'get', path: '/billing/payment-methods', summary: 'List payment methods', tags: ['Billing'] });
registerOpenApiRoute({ method: 'get', path: '/billing/invoices', summary: 'List invoices', tags: ['Billing'] });
registerOpenApiRoute({ method: 'post', path: '/billing/invoices', summary: 'Create invoice (idempotent)', tags: ['Billing'], requestSchema: createInvoiceSchema });
registerOpenApiRoute({ method: 'post', path: '/billing/lab-orders/:id/invoice', summary: 'Create invoice from lab order (idempotent)', tags: ['Billing'] });
registerOpenApiRoute({ method: 'post', path: '/billing/lab-invoices', summary: 'Create lab bill (sequential LAB-YYYY-NNNNN, optional immediate payment)', tags: ['Billing'], requestSchema: labInvoiceSchema });
registerOpenApiRoute({ method: 'post', path: '/billing/invoices/:id/credit-note', summary: 'Issue credit note against an invoice', tags: ['Billing'], requestSchema: creditNoteSchema });
registerOpenApiRoute({ method: 'post', path: '/billing/invoices/:id/void', summary: 'Void invoice', tags: ['Billing'], requestSchema: voidSchema });
registerOpenApiRoute({ method: 'post', path: '/billing/payments', summary: 'Record payment (idempotent)', tags: ['Billing'], requestSchema: paymentSchema });
registerOpenApiRoute({ method: 'post', path: '/billing/refunds', summary: 'Record refund (idempotent)', tags: ['Billing'], requestSchema: refundSchema });
registerOpenApiRoute({ method: 'get', path: '/billing/expenses', summary: 'List expenses', tags: ['Billing'] });
registerOpenApiRoute({ method: 'post', path: '/billing/expenses', summary: 'Create expense', tags: ['Billing'], requestSchema: expenseSchema });
registerOpenApiRoute({ method: 'get', path: '/billing/invoices/search', summary: 'Search/paginate invoices', tags: ['Billing'] });
registerOpenApiRoute({ method: 'get', path: '/billing/invoices/:id/print', summary: 'Print-ready invoice HTML (DUPLICATE COPY when requested)', tags: ['Billing'] });
registerOpenApiRoute({ method: 'get', path: '/billing/invoices/:id/pdf', summary: 'Invoice PDF (IDOR-guarded)', tags: ['Billing'] });
registerOpenApiRoute({ method: 'get', path: '/billing/payments/:id/receipt.pdf', summary: 'Payment receipt PDF (IDOR-guarded)', tags: ['Billing'] });
