import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { z } from 'zod';
import { IpdService } from './ipd.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

const wardSchema = z.object({
  code: z.string().min(2).max(30),
  name: z.string().min(2).max(100),
  wardType: z.enum(['GENERAL', 'PRIVATE', 'SEMI_PRIVATE', 'ICU', 'SPECIAL', 'EMERGENCY', 'FEMALE', 'MALE']),
  floor: z.string().optional(),
  dailyRate: z.coerce.number().min(0),
});

const bedSchema = z.object({
  wardId: z.string().uuid(),
  bedNumber: z.string().min(1).max(30),
  roomNumber: z.string().max(30).optional(),
  bedCategory: z.string().max(40).optional(),
});

const bedStatusSchema = z.object({
  status: z.enum(['AVAILABLE', 'RESERVED', 'MAINTENANCE']),
});

const vitalsSchema = z.object({
  temperature: z.string().max(20).optional(),
  bloodPressure: z.string().max(20).optional(),
  pulseRate: z.coerce.number().int().optional(),
  respRate: z.coerce.number().int().optional(),
  spo2: z.coerce.number().int().optional(),
  notes: z.string().optional(),
});

const nursingNoteSchema = z.object({
  shift: z.string().max(30).optional(),
  note: z.string().min(2),
});

const marSchema = z.object({
  medicineName: z.string().min(1).max(150),
  dosage: z.string().min(1).max(80),
  route: z.string().max(40).optional(),
  notes: z.string().optional(),
});

const admitSchema = z.object({
  patientId: z.string().uuid(),
  attendingDocId: z.string().uuid(),
  bedId: z.string().uuid(),
  admissionReason: z.string().min(2),
});

const noteSchema = z.object({
  noteType: z.enum(['DOCTOR_ROUND', 'NURSING_NOTE']),
  content: z.string().min(2),
});

const transferSchema = z.object({
  newBedId: z.string().uuid(),
});

const dischargeSchema = z.object({
  dischargeSummary: z.string().min(2),
  version: z.coerce.number().int().min(1).optional(),
});

@Controller('ipd')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class IpdController {
  constructor(private readonly ipdService: IpdService) {}

  @Get('wards')
  @RequirePermissions('ipd:read')
  async listWards() {
    return this.ipdService.listWards();
  }

  @Post('wards')
  @RequirePermissions('ipd:write')
  async createWard(@Body(new ZodValidationPipe(wardSchema)) body: z.infer<typeof wardSchema>) {
    return this.ipdService.createWard(body);
  }

  @Post('beds')
  @RequirePermissions('ipd:write')
  async createBed(@Body(new ZodValidationPipe(bedSchema)) body: z.infer<typeof bedSchema>) {
    return this.ipdService.createBed(body);
  }

  @Patch('beds/:id/status')
  @RequirePermissions('ipd:write')
  async updateBedStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(bedStatusSchema)) body: z.infer<typeof bedStatusSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ipdService.updateBedStatus(id, body.status, actor.id);
  }

  @Get('admissions')
  @RequirePermissions('ipd:read')
  async listAdmissions(@Query('status') status?: string) {
    return this.ipdService.listAdmissions(status);
  }

  @Get('admissions/:id')
  @RequirePermissions('ipd:read')
  async getAdmission(@Param('id', ParseUUIDPipe) id: string) {
    return this.ipdService.getAdmissionDetails(id);
  }

  @Post('admissions')
  @RequirePermissions('ipd:write')
  async admit(
    @Body(new ZodValidationPipe(admitSchema)) body: z.infer<typeof admitSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.ipdService.admitPatient(body, actor.id, req.ip);
  }

  @Post('admissions/:id/notes')
  @RequirePermissions('ipd:write')
  async addNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(noteSchema)) body: z.infer<typeof noteSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ipdService.addNote(id, body.noteType, body.content, actor.fullName);
  }

  @Post('admissions/:id/transfer')
  @RequirePermissions('ipd:write')
  async transfer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(transferSchema)) body: z.infer<typeof transferSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.ipdService.transferBed(id, body.newBedId, actor.id, req.ip);
  }

  @Post('admissions/:id/vitals')
  @RequirePermissions('ipd:write')
  async recordVitals(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(vitalsSchema)) body: z.infer<typeof vitalsSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ipdService.recordVitals(id, body, actor.id);
  }

  @Post('admissions/:id/nursing-notes')
  @RequirePermissions('ipd:write')
  async addNursingNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(nursingNoteSchema)) body: z.infer<typeof nursingNoteSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ipdService.addNursingNote(id, body, actor.id);
  }

  @Post('admissions/:id/mar')
  @RequirePermissions('ipd:write')
  async recordMar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(marSchema)) body: z.infer<typeof marSchema>,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.ipdService.recordMedicationAdministration(id, body, actor.id);
  }

  @Post('admissions/:id/discharge')
  @RequirePermissions('ipd:write')
  async discharge(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(dischargeSchema)) body: z.infer<typeof dischargeSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.ipdService.discharge(id, body.dischargeSummary, actor, req.ip, body.version);
  }

  @Get('admissions/:id/admission.pdf')
  @RequirePermissions('ipd:read')
  async downloadAdmissionPdf(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthenticatedUser, @Res() res: Response) {
    const { buffer, filename } = await this.ipdService.getAdmissionPdf(id, actor);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Get('admissions/:id/discharge-summary.pdf')
  @RequirePermissions('ipd:read')
  async downloadDischargePdf(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthenticatedUser, @Res() res: Response) {
    const { buffer, filename } = await this.ipdService.getDischargeSummaryPdf(id, actor);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }
}

registerOpenApiRoute({ method: 'get', path: '/ipd/wards', summary: 'List wards', tags: ['IPD'] });
registerOpenApiRoute({ method: 'post', path: '/ipd/wards', summary: 'Create ward', tags: ['IPD'], requestSchema: wardSchema });
registerOpenApiRoute({ method: 'post', path: '/ipd/beds', summary: 'Create bed', tags: ['IPD'], requestSchema: bedSchema });
registerOpenApiRoute({ method: 'patch', path: '/ipd/beds/:id/status', summary: 'Update bed status', tags: ['IPD'], requestSchema: bedStatusSchema });
registerOpenApiRoute({ method: 'get', path: '/ipd/admissions', summary: 'List admissions', tags: ['IPD'] });
registerOpenApiRoute({ method: 'get', path: '/ipd/admissions/:id', summary: 'Admission details', tags: ['IPD'] });
registerOpenApiRoute({ method: 'post', path: '/ipd/admissions', summary: 'Admit patient to a bed', tags: ['IPD'], requestSchema: admitSchema });
registerOpenApiRoute({ method: 'post', path: '/ipd/admissions/:id/notes', summary: 'Add clinical note (blocked after discharge)', tags: ['IPD'], requestSchema: noteSchema });
registerOpenApiRoute({ method: 'post', path: '/ipd/admissions/:id/transfer', summary: 'Transfer bed', tags: ['IPD'], requestSchema: transferSchema });
registerOpenApiRoute({ method: 'post', path: '/ipd/admissions/:id/vitals', summary: 'Record vitals', tags: ['IPD'], requestSchema: vitalsSchema });
registerOpenApiRoute({ method: 'post', path: '/ipd/admissions/:id/nursing-notes', summary: 'Add nursing note', tags: ['IPD'], requestSchema: nursingNoteSchema });
registerOpenApiRoute({ method: 'post', path: '/ipd/admissions/:id/mar', summary: 'Record medication administration', tags: ['IPD'], requestSchema: marSchema });
registerOpenApiRoute({ method: 'post', path: '/ipd/admissions/:id/discharge', summary: 'Discharge patient (+invoice)', tags: ['IPD'], requestSchema: dischargeSchema });
registerOpenApiRoute({ method: 'get', path: '/ipd/admissions/:id/admission.pdf', summary: 'Admission form PDF (IDOR-guarded)', tags: ['IPD'] });
registerOpenApiRoute({ method: 'get', path: '/ipd/admissions/:id/discharge-summary.pdf', summary: 'Discharge summary PDF (IDOR-guarded)', tags: ['IPD'] });
