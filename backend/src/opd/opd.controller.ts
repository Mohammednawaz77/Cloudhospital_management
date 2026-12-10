import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { z } from 'zod';
import { OpdService } from './opd.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

const walkInSchema = z.object({
  patientId: z.string().uuid(),
});

const receptionVisitSchema = z.object({
  patientId: z.string().uuid().optional(),
  firstName: z.string().min(1).max(80).optional(),
  lastName: z.string().max(80).optional(),
  ageYears: z.coerce.number().int().min(0).max(130).optional(),
  dateOfBirth: z.string().optional(),
  gender: z.enum(['Male', 'Female', 'Other']).optional(),
  phone: z.string().min(5).max(30).optional(),
  address: z.string().optional(),
  city: z.string().max(80).optional(),
  confirmDuplicate: z.boolean().optional(),
  doctorId: z.string().uuid(),
  consultationFee: z.coerce.number().min(0).optional(),
  amountPaid: z.coerce.number().min(0).optional(),
  paymentMethodId: z.string().uuid().optional(),
});

const closeEncounterSchema = z.object({
  reason: z.enum(['BILLED', 'LEFT', 'MISTAKE']),
  version: z.coerce.number().int().min(1).optional(),
});

const consultationSchema = z.object({
  encounterId: z.string().uuid(),
  patientId: z.string().uuid(),
  doctorId: z.string().uuid(),
  chiefComplaint: z.string().min(2),
  observations: z.string().optional(),
  vitalsJson: z.record(z.union([z.string(), z.number()])).optional(),
  diagnosis: z.string().optional(),
  treatmentPlan: z.string().optional(),
  followUpDate: z.string().optional(),
  prescriptionNotes: z.string().optional(),
  prescriptionItems: z
    .array(
      z.object({
        medicineId: z.string().uuid().optional(),
        medicineName: z.string().min(1),
        dosage: z.string().min(1),
        frequency: z.string().min(1),
        duration: z.string().min(1),
        quantity: z.coerce.number().int().min(1),
        instructions: z.string().optional(),
      }),
    )
    .optional(),
  labTestIds: z.array(z.string().uuid()).optional(),
});

@Controller('opd')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class OpdController {
  constructor(private readonly opdService: OpdService) {}

  @Get('queue')
  @RequirePermissions('opd:read')
  async getQueue(@CurrentUser() actor: AuthenticatedUser) {
    return this.opdService.getQueue(actor);
  }

  @Get('reception-queue')
  @RequirePermissions('reception:manage')
  async getReceptionQueue(@CurrentUser() actor: AuthenticatedUser) {
    return this.opdService.getQueue(actor);
  }

  @Post('encounters')
  @RequirePermissions('reception:manage')
  async createWalkIn(
    @Body(new ZodValidationPipe(walkInSchema)) body: z.infer<typeof walkInSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.opdService.createWalkInEncounter(body.patientId, actor.id, req.ip);
  }

  @Post('reception-visit')
  @RequirePermissions('reception:manage')
  async createReceptionVisit(
    @Body(new ZodValidationPipe(receptionVisitSchema)) body: z.infer<typeof receptionVisitSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.opdService.createReceptionVisit(body, actor.id, req.ip);
  }

  @Post('encounters/:id/close')
  @RequirePermissions('reception:manage')
  async closeEncounter(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(closeEncounterSchema)) body: z.infer<typeof closeEncounterSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.opdService.closeOpdEncounter(id, actor.id, body.reason, req.ip, body.version);
  }

  @Get('consultations')
  @RequirePermissions('opd:read')
  async listConsultations(@CurrentUser() actor: AuthenticatedUser) {
    return this.opdService.listConsultations(actor);
  }

  @Post('consultations')
  @RequirePermissions('opd:write')
  async createConsultation(
    @Body(new ZodValidationPipe(consultationSchema)) body: z.infer<typeof consultationSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.opdService.createConsultation(body, actor, req.ip);
  }

  @Get('prescriptions/:id/pdf')
  @RequirePermissions('opd:read')
  async downloadPrescriptionPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.opdService.getPrescriptionPdf(id, actor);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }
}

registerOpenApiRoute({ method: 'get', path: '/opd/queue', summary: 'Doctor OPD queue', tags: ['OPD'] });
registerOpenApiRoute({ method: 'get', path: '/opd/reception-queue', summary: 'Reception OPD queue', tags: ['OPD'] });
registerOpenApiRoute({ method: 'post', path: '/opd/encounters', summary: 'Create walk-in encounter', tags: ['OPD'], requestSchema: walkInSchema });
registerOpenApiRoute({ method: 'post', path: '/opd/reception-visit', summary: 'Create reception visit (existing or new patient)', tags: ['OPD'], requestSchema: receptionVisitSchema });
registerOpenApiRoute({ method: 'post', path: '/opd/encounters/:id/close', summary: 'Close encounter (BILLED/LEFT/MISTAKE)', tags: ['OPD'], requestSchema: closeEncounterSchema });
registerOpenApiRoute({ method: 'get', path: '/opd/consultations', summary: 'List consultations', tags: ['OPD'] });
registerOpenApiRoute({ method: 'post', path: '/opd/consultations', summary: 'Create consultation + prescription', tags: ['OPD'], requestSchema: consultationSchema });
registerOpenApiRoute({ method: 'get', path: '/opd/prescriptions/:id/pdf', summary: 'Download prescription PDF (IDOR-guarded)', tags: ['OPD'] });
