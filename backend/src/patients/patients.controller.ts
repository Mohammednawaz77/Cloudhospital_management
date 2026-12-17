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
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { z } from 'zod';
import { PatientsService } from './patients.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

const createPatientSchema = z.object({
  firstName: z.string().min(1).max(80),
  lastName: z.string().min(1).max(80),
  gender: z.enum(['Male', 'Female', 'Other']),
  ageYears: z.coerce.number().int().min(0).max(130).optional(),
  dateOfBirth: z.string().optional(),
  bloodGroup: z.string().max(10).optional(),
  phone: z.string().min(5).max(30),
  alternatePhone: z.string().max(30).optional(),
  email: z.string().email().optional().or(z.literal('')),
  address: z.string().optional(),
  city: z.string().max(80).optional(),
  emergencyContact: z.string().max(120).optional(),
  emergencyPhone: z.string().max(30).optional(),
  allergies: z.string().optional(),
  medicalHistory: z.string().optional(),
  confirmDuplicate: z.boolean().optional(),
});

const updatePatientSchema = createPatientSchema.partial();

@Controller('patients')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class PatientsController {
  constructor(private readonly patientsService: PatientsService) {}

  @Get()
  @RequirePermissions('patients:read')
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('search') search?: string,
    @Query('gender') gender?: string,
    @Query('limit') limit?: string,
  ) {
    return this.patientsService.list(search, gender, actor, limit ? Number(limit) : undefined);
  }

  @Get(':id')
  @RequirePermissions('patients:read')
  async getById(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.patientsService.getById(id, actor);
  }

  @Post()
  @RequirePermissions('patients:write')
  async create(
    @Body(new ZodValidationPipe(createPatientSchema)) body: z.infer<typeof createPatientSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.patientsService.create(body, actor.id, req.ip);
  }

  @Patch(':id')
  @RequirePermissions('patients:write')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updatePatientSchema)) body: z.infer<typeof updatePatientSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.patientsService.update(id, body, actor.id, req.ip);
  }
}

registerOpenApiRoute({ method: 'get', path: '/patients', summary: 'List patients (doctor-scoped)', tags: ['Patients'] });
registerOpenApiRoute({ method: 'get', path: '/patients/:id', summary: 'Get patient by id (PHI-audited)', tags: ['Patients'] });
registerOpenApiRoute({ method: 'post', path: '/patients', summary: 'Register patient', tags: ['Patients'], requestSchema: createPatientSchema });
registerOpenApiRoute({ method: 'patch', path: '/patients/:id', summary: 'Update patient', tags: ['Patients'], requestSchema: updatePatientSchema });
