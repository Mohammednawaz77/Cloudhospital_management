import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { z } from 'zod';
import { UsersService } from './users.service';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { registerOpenApiRoute } from '../openapi/openapi.registry';

const createUserSchema = z.object({
  username: z.string().min(3).max(50).regex(/^[a-zA-Z0-9_.-]+$/),
  fullName: z.string().min(2).max(120),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().max(30).optional(),
  password: z.string().min(8).max(128),
  roleCode: z.string().min(2).max(50),
  mustChangePassword: z.boolean().optional(),
});

const updateStatusSchema = z.object({
  isActive: z.boolean(),
});

const updateUserSchema = z.object({
  username: z.string().min(3).max(50).regex(/^[a-zA-Z0-9_.-]+$/).optional(),
  fullName: z.string().min(2).max(120).optional(),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().max(30).optional(),
  password: z.string().min(8).max(128).optional(),
  roleCode: z.string().min(2).max(50).optional(),
});

@Controller('users')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermissions('users:manage')
  async listUsers() {
    return this.usersService.listUsers();
  }

  @Get('roles')
  @RequirePermissions('users:manage')
  async listRoles() {
    return this.usersService.listRoles();
  }

  @Post()
  @RequirePermissions('users:manage')
  async createUser(
    @Body(new ZodValidationPipe(createUserSchema))
    body: z.infer<typeof createUserSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.usersService.createUser(body, actor.id, req.ip);
  }

  @Patch(':id/status')
  @RequirePermissions('users:manage')
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateStatusSchema))
    body: z.infer<typeof updateStatusSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.usersService.updateUserStatus(
      id,
      body.isActive,
      actor.id,
      req.ip,
    );
  }

  @Patch(':id')
  @RequirePermissions('users:manage')
  async updateUser(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateUserSchema))
    body: z.infer<typeof updateUserSchema>,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.usersService.updateUser(id, body, actor.id, req.ip);
  }

  @Delete(':id')
  @RequirePermissions('users:manage')
  async deleteUser(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.usersService.deleteUser(id, actor.id, req.ip);
  }

  @Post(':id/reset-password')
  @RequirePermissions('users:manage')
  @Throttle({ default: { limit: 5, ttl: 3600000 } })
  async resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.usersService.resetPasswordWithTemporaryPassword(id, actor.id, req.ip);
  }

  @Post(':id/force-password-change')
  @RequirePermissions('users:manage')
  @Throttle({ default: { limit: 5, ttl: 3600000 } })
  async forcePasswordChange(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.usersService.forcePasswordChange(id, actor.id, req.ip);
  }

  @Get(':id/sessions')
  @RequirePermissions('users:manage')
  async listSessions(@Param('id', ParseUUIDPipe) id: string) {
    return this.usersService.listUserSessions(id);
  }

  @Post(':id/revoke-sessions')
  @RequirePermissions('users:manage')
  async revokeSessions(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.usersService.revokeUserSessions(id, actor.id, req.ip);
  }

  @Get(':id/activity')
  @RequirePermissions('users:manage')
  async getActivity(@Param('id', ParseUUIDPipe) id: string) {
    return this.usersService.getUserActivity(id);
  }
}

registerOpenApiRoute({ method: 'get', path: '/users', summary: 'List users', tags: ['Users'] });
registerOpenApiRoute({ method: 'get', path: '/users/roles', summary: 'List roles', tags: ['Users'] });
registerOpenApiRoute({ method: 'post', path: '/users', summary: 'Create user', tags: ['Users'], requestSchema: createUserSchema });
registerOpenApiRoute({ method: 'patch', path: '/users/:id/status', summary: 'Activate/deactivate user', tags: ['Users'], requestSchema: updateStatusSchema });
registerOpenApiRoute({ method: 'patch', path: '/users/:id', summary: 'Update user details', tags: ['Users'], requestSchema: updateUserSchema });
registerOpenApiRoute({ method: 'delete', path: '/users/:id', summary: 'Soft-delete user', tags: ['Users'] });
registerOpenApiRoute({ method: 'post', path: '/users/:id/reset-password', summary: 'Issue a temporary password (forces change on next login, revokes sessions)', tags: ['Users'] });
registerOpenApiRoute({ method: 'post', path: '/users/:id/force-password-change', summary: 'Force user to change password on next login (does not change current password)', tags: ['Users'] });
registerOpenApiRoute({ method: 'get', path: '/users/:id/sessions', summary: 'List user sessions', tags: ['Users'] });
registerOpenApiRoute({ method: 'post', path: '/users/:id/revoke-sessions', summary: 'Revoke all user sessions', tags: ['Users'] });
registerOpenApiRoute({ method: 'get', path: '/users/:id/activity', summary: 'User audit activity', tags: ['Users'] });
