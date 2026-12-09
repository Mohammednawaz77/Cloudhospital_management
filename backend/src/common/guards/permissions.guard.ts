import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ANY_PERMISSIONS_KEY,
  PERMISSIONS_KEY,
} from '../decorators/require-permissions.decorator';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPermissions || requiredPermissions.length === 0) {
      const anyPermissions = this.reflector.getAllAndOverride<string[]>(
        ANY_PERMISSIONS_KEY,
        [context.getHandler(), context.getClass()],
      );
      if (!anyPermissions || anyPermissions.length === 0) {
        return true;
      }
      const anyRequest = context.switchToHttp().getRequest();
      const anyUser: AuthenticatedUser | undefined = anyRequest.user;
      if (!anyUser) {
        throw new ForbiddenException('Missing authenticated user context');
      }
      if (!anyPermissions.some((perm) => anyUser.permissions.includes(perm))) {
        throw new ForbiddenException('Insufficient permissions for this action');
      }
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user: AuthenticatedUser | undefined = request.user;

    if (!user) {
      throw new ForbiddenException('Missing authenticated user context');
    }

    const hasAll = requiredPermissions.every((perm) =>
      user.permissions.includes(perm),
    );

    if (!hasAll) {
      throw new ForbiddenException('Insufficient permissions for this action');
    }

    return true;
  }
}
