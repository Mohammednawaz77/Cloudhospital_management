import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { z } from 'zod';
import { StaffService } from './staff.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequireAnyPermissions, RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

const createStaffSchema = z.object({
  firstName: z.string().min(1).max(80),
  lastName: z.string().min(1).max(80),
  jobTitle: z.string().min(2).max(100),
  departmentId: z.string().uuid().optional(),
  phone: z.string().min(5).max(30),
  email: z.string().email().optional().or(z.literal('')),
  employmentType: z.string().max(30).optional(),
  userId: z.string().uuid().optional(),
});

const createDoctorSchema = z.object({
  staffId: z.string().uuid(),
  departmentId: z.string().uuid(),
  registrationNumber: z.string().min(2).max(80).optional().or(z.literal('')),
  specialization: z.string().min(2).max(120),
  qualification: z.string().min(2).max(150),
  consultationFee: z.coerce.number().min(0),
});

const createDepartmentSchema = z.object({
  code: z.string().min(2).max(30),
  name: z.string().min(2).max(100),
  description: z.string().optional(),
});

const updateStaffSchema = z.object({
  firstName: z.string().min(1).max(80),
  lastName: z.string().min(1).max(80),
  jobTitle: z.string().min(2).max(100),
  departmentId: z.string().uuid().optional(),
  phone: z.string().min(5).max(30),
  email: z.string().email().optional().or(z.literal('')),
});

const updateDoctorSchema = z.object({
  departmentId: z.string().uuid(),
  registrationNumber: z.string().min(2).max(80).optional().or(z.literal('')),
  specialization: z.string().min(2).max(120),
  qualification: z.string().min(2).max(150),
  consultationFee: z.coerce.number().min(0),
});

@Controller()
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class StaffController {
  constructor(private readonly staffService: StaffService) {}

  @Get('departments')
  @RequireAnyPermissions('doctors:read', 'staff:manage', 'appointments:read', 'reception:manage')
  async listDepartments() {
    return this.staffService.listDepartments();
  }

  @Post('departments')
  @RequirePermissions('settings:manage')
  async createDepartment(
    @Body(new ZodValidationPipe(createDepartmentSchema)) body: z.infer<typeof createDepartmentSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.staffService.createDepartment(body, actor.id, req.ip);
  }

  @Get('staff')
  @RequirePermissions('staff:manage')
  async listStaff() {
    return this.staffService.listStaff();
  }

  @Post('staff')
  @RequirePermissions('staff:manage')
  async createStaff(
    @Body(new ZodValidationPipe(createStaffSchema)) body: z.infer<typeof createStaffSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.staffService.createStaff(body, actor.id, req.ip);
  }

  @Get('doctors/lookup')
  async listDoctorsLookup() {
    return this.staffService.listDoctorsLookup();
  }

  @Get('doctors')
  @RequirePermissions('doctors:read')
  async listDoctors(@Query('departmentId') departmentId?: string) {
    return this.staffService.listDoctors(departmentId);
  }

  @Post('doctors')
  @RequirePermissions('doctors:manage')
  async createDoctor(
    @Body(new ZodValidationPipe(createDoctorSchema)) body: z.infer<typeof createDoctorSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.staffService.createDoctor(body, actor.id, req.ip);
  }

  @Delete('staff/:id')
  @RequirePermissions('staff:manage')
  async deleteStaff(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.staffService.deleteStaff(id, actor.id, req.ip);
  }

  @Patch('staff/:id')
  @RequirePermissions('staff:manage')
  async updateStaff(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateStaffSchema)) body: z.infer<typeof updateStaffSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.staffService.updateStaff(id, body, actor.id, req.ip);
  }

  @Delete('doctors/:id')
  @RequirePermissions('doctors:manage')
  async deleteDoctor(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.staffService.deleteDoctor(id, actor.id, req.ip);
  }

  @Patch('doctors/:id')
  @RequirePermissions('doctors:manage')
  async updateDoctor(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateDoctorSchema)) body: z.infer<typeof updateDoctorSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.staffService.updateDoctor(id, body, actor.id, req.ip);
  }
}

registerOpenApiRoute({ method: 'get', path: '/departments', summary: 'List departments', tags: ['Staff'] });
registerOpenApiRoute({ method: 'post', path: '/departments', summary: 'Create department', tags: ['Staff'], requestSchema: createDepartmentSchema });
registerOpenApiRoute({ method: 'get', path: '/staff', summary: 'List staff', tags: ['Staff'] });
registerOpenApiRoute({ method: 'post', path: '/staff', summary: 'Create staff member', tags: ['Staff'], requestSchema: createStaffSchema });
registerOpenApiRoute({ method: 'get', path: '/doctors/lookup', summary: 'List doctors for referral lookup (any signed-in staff)', tags: ['Staff'] });
registerOpenApiRoute({ method: 'get', path: '/doctors', summary: 'List doctors', tags: ['Staff'] });
registerOpenApiRoute({ method: 'post', path: '/doctors', summary: 'Create doctor profile', tags: ['Staff'], requestSchema: createDoctorSchema });
registerOpenApiRoute({ method: 'delete', path: '/staff/:id', summary: 'Soft-delete staff member', tags: ['Staff'] });
registerOpenApiRoute({ method: 'patch', path: '/staff/:id', summary: 'Update staff member', tags: ['Staff'], requestSchema: updateStaffSchema });
registerOpenApiRoute({ method: 'delete', path: '/doctors/:id', summary: 'Soft-delete doctor profile', tags: ['Staff'] });
registerOpenApiRoute({ method: 'patch', path: '/doctors/:id', summary: 'Update doctor profile', tags: ['Staff'], requestSchema: updateDoctorSchema });
