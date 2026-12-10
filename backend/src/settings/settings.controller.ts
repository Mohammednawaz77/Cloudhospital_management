import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { z } from 'zod';
import { SettingsService } from './settings.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

const updateHospitalSchema = z.object({
  hospitalName: z.string().min(2).max(150),
  tagline: z.string().max(200).optional(),
  registrationNumber: z.string().max(80).optional(),
  addressLine1: z.string().min(2).max(200),
  addressLine2: z.string().max(200).optional(),
  city: z.string().min(1).max(80),
  state: z.string().min(1).max(80),
  postalCode: z.string().min(2).max(20),
  country: z.string().min(2).max(80),
  phone: z.string().min(5).max(30),
  email: z.string().email().optional().or(z.literal('')),
  website: z.string().max(150).optional(),
  logoUrl: z.string().max(2000000).optional(),
  currencyCode: z.string().min(3).max(10),
  currencySymbol: z.string().min(1).max(10),
  timezone: z.string().min(2).max(60),
});

@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('hospital')
  @UseGuards(SessionAuthGuard)
  async getHospitalSettings() {
    return this.settingsService.getHospitalSettings();
  }

  @Patch('hospital')
  @UseGuards(SessionAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  async updateHospitalSettings(
    @Body(new ZodValidationPipe(updateHospitalSchema))
    body: z.infer<typeof updateHospitalSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.settingsService.updateHospitalSettings(body, actor.id, req.ip);
  }
}

registerOpenApiRoute({ method: 'get', path: '/settings/hospital', summary: 'Get hospital settings (authenticated)', tags: ['Settings'] });
registerOpenApiRoute({ method: 'patch', path: '/settings/hospital', summary: 'Update hospital settings', tags: ['Settings'], requestSchema: updateHospitalSchema });
