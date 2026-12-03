import { Body, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { z } from 'zod';
import { StaffService } from './staff.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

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

@Controller()
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class StaffController {
  constructor(private readonly staffService: StaffService) {}

  @Get('departments')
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
}
