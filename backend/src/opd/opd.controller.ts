import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { z } from 'zod';
import { OpdService } from './opd.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

const walkInSchema = z.object({
  patientId: z.string().uuid(),
});

const consultationSchema = z.object({
  encounterId: z.string().uuid(),
  patientId: z.string().uuid(),
  doctorId: z.string().uuid(),
  chiefComplaint: z.string().min(2),
  observations: z.string().optional(),
  diagnosis: z.string().optional(),
  treatmentPlan: z.string().optional(),
  followUpDate: z.string().optional(),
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
  async getQueue() {
    return this.opdService.getQueue();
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

  @Get('consultations')
  @RequirePermissions('opd:read')
  async listConsultations() {
    return this.opdService.listConsultations();
  }

  @Post('consultations')
  @RequirePermissions('opd:write')
  async createConsultation(
    @Body(new ZodValidationPipe(consultationSchema)) body: z.infer<typeof consultationSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.opdService.createConsultation(body, actor.id, req.ip);
  }
}
