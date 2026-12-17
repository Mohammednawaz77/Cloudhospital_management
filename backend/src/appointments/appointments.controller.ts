import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { z } from 'zod';
import { AppointmentsService } from './appointments.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

const createApptSchema = z.object({
  patientId: z.string().uuid(),
  doctorId: z.string().uuid(),
  departmentId: z.string().uuid(),
  scheduledAt: z.string(),
  reason: z.string().optional(),
  notes: z.string().optional(),
  createInvoice: z.boolean().optional(),
  paymentMethodId: z.string().uuid().optional(),
  amountPaid: z.coerce.number().min(0).optional(),
  discount: z.coerce.number().min(0).optional(),
  otherCharges: z.coerce.number().min(0).optional(),
  referenceNo: z.string().optional(),
});

const updateStatusSchema = z.object({
  status: z.enum([
    'SCHEDULED',
    'CHECKED_IN',
    'IN_CONSULTATION',
    'COMPLETED',
    'CANCELLED',
    'NO_SHOW',
    'RESCHEDULED',
  ]),
  scheduledAt: z.string().optional(),
});

@Controller('appointments')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class AppointmentsController {
  constructor(private readonly appointmentsService: AppointmentsService) {}

  @Get()
  @RequirePermissions('appointments:read')
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('date') date?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.appointmentsService.list(date, status, search, actor);
  }

  @Get('availability')
  @RequirePermissions('appointments:read')
  async checkAvailability(
    @Query('doctorId', ParseUUIDPipe) doctorId: string,
    @Query('date') date?: string,
  ) {
    return this.appointmentsService.getDoctorAvailability(doctorId, date);
  }

  @Get(':id/receipt.pdf')
  @RequirePermissions('appointments:read')
  async downloadReceiptPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.appointmentsService.getAppointmentReceiptPdf(id, actor);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Post()
  @RequirePermissions('appointments:write')
  async create(
    @Body(new ZodValidationPipe(createApptSchema)) body: z.infer<typeof createApptSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.appointmentsService.create(body, actor.id, req.ip);
  }

  @Patch(':id/status')
  @RequirePermissions('appointments:write')
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateStatusSchema)) body: z.infer<typeof updateStatusSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.appointmentsService.updateStatus(
      id,
      body.status,
      body.scheduledAt,
      actor.id,
      req.ip,
    );
  }
}

registerOpenApiRoute({ method: 'get', path: '/appointments', summary: 'List appointments (doctor-scoped)', tags: ['Appointments'] });
registerOpenApiRoute({ method: 'get', path: '/appointments/availability', summary: 'Doctor availability for a date', tags: ['Appointments'] });
registerOpenApiRoute({ method: 'get', path: '/appointments/:id/receipt.pdf', summary: 'Download appointment receipt PDF (IDOR-guarded)', tags: ['Appointments'] });
registerOpenApiRoute({ method: 'post', path: '/appointments', summary: 'Create appointment', tags: ['Appointments'], requestSchema: createApptSchema });
registerOpenApiRoute({ method: 'patch', path: '/appointments/:id/status', summary: 'Update appointment status', tags: ['Appointments'], requestSchema: updateStatusSchema });
