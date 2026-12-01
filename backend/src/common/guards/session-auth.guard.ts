import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const cookieName = this.config.get<string>('SESSION_COOKIE_NAME', 'ch_sid');
    const rawToken: string | undefined = request.cookies?.[cookieName];

    if (!rawToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const tokenHash = createHash('sha256').update(rawToken).digest('hex');

    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            userRoles: {
              include: {
                role: {
                  include: {
                    rolePermissions: {
                      include: { permission: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt <= new Date() ||
      !session.user ||
      !session.user.isActive ||
      session.user.deletedAt !== null
    ) {
      throw new UnauthorizedException('Invalid or expired session');
    }

    const roles = session.user.userRoles.map((ur) => ur.role.code);
    const permissionSet = new Set<string>();
    for (const ur of session.user.userRoles) {
      for (const rp of ur.role.rolePermissions) {
        permissionSet.add(rp.permission.code);
      }
    }

    const authUser: AuthenticatedUser = {
      id: session.user.id,
      username: session.user.username,
      fullName: session.user.fullName,
      email: session.user.email,
      roles,
      permissions: Array.from(permissionSet),
      sessionId: session.id,
    };

    request.user = authUser;
    return true;
  }
}
