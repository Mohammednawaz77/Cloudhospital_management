import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { z } from 'zod';
import { AuditService } from './audit.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '../common/decorators/require-permissions.decorator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

const breakGlassSchema = z.object({
  entityType: z.enum([
    'patient',
    'lab_order',
    'invoice',
    'pharmacy_sale',
    'appointment',
    'admission',
    'prescription',
  ]),
  entityId: z.string().uuid(),
  reason: z.string().trim().min(10).max(500),
});

@Controller('audit-logs')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions('audit:read')
  async list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('action') action?: string,
  ) {
    return this.auditService.list(
      page ? Number(page) : 1,
      limit ? Number(limit) : 25,
      action,
    );
  }

  // Phase 3: full audit export — SUPER_ADMIN only (broader than audit:read).
  @Get('export.csv')
  async exportCsv(
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    if (!user.roles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('Audit export is restricted to SUPER_ADMIN');
    }
    const csv = await this.auditService.exportCsv();
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="audit-logs-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    res.send(csv);
  }

  // Phase 3 break-glass: doctor/hospital-manager emergency access with a
  // mandatory reason, valid 15 minutes for one record, fully audited.
  @Post('break-glass')
  @RequireAnyPermissions(
    'opd:read',
    'laboratory:read',
    'ipd:read',
    'billing:read',
    'pharmacy:read',
    'appointments:read',
    'patients:read',
  )
  async breakGlass(
    @Body(new ZodValidationPipe(breakGlassSchema))
    body: z.infer<typeof breakGlassSchema>,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    if (
      !user.roles.includes('DOCTOR') &&
      !user.roles.includes('SUPER_ADMIN') &&
      !user.roles.includes('HOSPITAL_MANAGER')
    ) {
      throw new ForbiddenException(
        'Break-glass access is restricted to DOCTOR, HOSPITAL_MANAGER and SUPER_ADMIN roles',
      );
    }
    return this.auditService.grantBreakGlass({
      userId: user.id,
      entityType: body.entityType,
      entityId: body.entityId,
      reason: body.reason,
      ipAddress: req.ip,
    });
  }
}

registerOpenApiRoute({ method: 'get', path: '/audit-logs', summary: 'List audit logs (paginated)', tags: ['Audit'] });
registerOpenApiRoute({ method: 'get', path: '/audit-logs/export.csv', summary: 'Export audit logs CSV (SUPER_ADMIN only)', tags: ['Audit'] });
registerOpenApiRoute({ method: 'post', path: '/audit-logs/break-glass', summary: 'Grant 15-min break-glass access to one record (reason required)', tags: ['Audit'], requestSchema: breakGlassSchema });
