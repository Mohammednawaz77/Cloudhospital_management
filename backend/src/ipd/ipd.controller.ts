import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { z } from 'zod';
import { IpdService } from './ipd.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

const wardSchema = z.object({
  code: z.string().min(2).max(30),
  name: z.string().min(2).max(100),
  wardType: z.enum(['GENERAL', 'PRIVATE', 'SEMI_PRIVATE', 'ICU']),
  floor: z.string().optional(),
  dailyRate: z.coerce.number().min(0),
});

const bedSchema = z.object({
  wardId: z.string().uuid(),
  bedNumber: z.string().min(1).max(30),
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

  @Get('admissions')
  @RequirePermissions('ipd:read')
  async listAdmissions(@Query('status') status?: string) {
    return this.ipdService.listAdmissions(status);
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

  @Post('admissions/:id/discharge')
  @RequirePermissions('ipd:write')
  async discharge(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(dischargeSchema)) body: z.infer<typeof dischargeSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.ipdService.discharge(id, body.dischargeSummary, actor.id, req.ip);
  }

  @Get('admissions/:id/discharge-summary.pdf')
  @RequirePermissions('ipd:read')
  async downloadDischargePdf(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { buffer, filename } = await this.ipdService.getDischargeSummaryPdf(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }
}
