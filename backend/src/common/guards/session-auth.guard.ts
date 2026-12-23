import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

/**
 * Phase 3 session policy (in addition to the existing opaque-token checks):
 *  - Absolute cap: `absoluteExpiresAt` fixed at login (never extended).
 *  - Idle timeout: no activity for SESSION_IDLE_MINUTES (default 48h for
 *    normal sessions; 7 days for long-lived remember-me sessions, whose
 *    login span exceeds 48h) → session rejected.
 *  - Touch: `lastSeenAt` updated at most once per 60s (throttled write).
 *  - Rotation: after SESSION_ROTATION_AFTER_MINUTES (default 6h) the token
 *    and CSRF cookie are reissued (same absolute expiry) via response headers.
 */
@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private cookieOptions(expires?: Date) {
    const cookieSecure =
      this.config.get<string>('COOKIE_SECURE', 'false') === 'true';
    const sameSite = this.config.get<'lax' | 'strict' | 'none'>(
      'COOKIE_SAME_SITE',
      cookieSecure ? 'none' : 'lax',
    );
    return {
      httpOnly: true,
      secure: cookieSecure,
      sameSite,
      path: '/',
      ...(expires ? { expires } : {}),
    } as const;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const cookieName = this.config.get<string>('SESSION_COOKIE_NAME', 'ch_sid');
    const rawToken: string | undefined = request.cookies?.[cookieName];

    if (!rawToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const now = new Date();

    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
        lastSeenAt: true,
        absoluteExpiresAt: true,
        user: {
          select: {
            id: true,
            username: true,
            fullName: true,
            email: true,
            isActive: true,
            mustChangePassword: true,
            totpEnabled: true,
            deletedAt: true,
            userRoles: {
              select: {
                role: {
                  select: {
                    code: true,
                    rolePermissions: {
                      select: {
                        permission: { select: { code: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    const absoluteExpiry = session?.absoluteExpiresAt ?? session?.expiresAt;
    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt <= now ||
      (absoluteExpiry !== null && absoluteExpiry !== undefined && absoluteExpiry <= now) ||
      !session.user ||
      !session.user.isActive ||
      session.user.deletedAt !== null
    ) {
      throw new UnauthorizedException('Invalid or expired session');
    }

    // Idle timeout (legacy sessions without lastSeenAt anchor on createdAt;
    // missing timestamps fall back to request time so odd rows fail soft
    // rather than crashing the guard).
    const createdMs = session.createdAt ? session.createdAt.getTime() : now.getTime();
    const absoluteMs = absoluteExpiry ? absoluteExpiry.getTime() : now.getTime() + 12 * 3600e3;
    const spanMs = absoluteMs - createdMs;
    const isLongLived = spanMs > 48 * 60 * 60 * 1000;
    const idleMinutes = isLongLived
      ? 7 * 24 * 60
      : Number(this.config.get<string>('SESSION_IDLE_MINUTES', '2880'));
    const lastActivityMs =
      (session.lastSeenAt ?? session.createdAt)?.getTime() ?? now.getTime();
    if (now.getTime() - lastActivityMs > idleMinutes * 60 * 1000) {
      throw new UnauthorizedException('Session expired due to inactivity');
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
      mustChangePassword: session.user.mustChangePassword,
      totpEnabled: session.user.totpEnabled,
    };

    request.user = authUser;

    // Throttled activity touch (best-effort; never fail the request on it).
    if (now.getTime() - lastActivityMs > 60 * 1000) {
      try {
        await this.prisma.session.update({
          where: { id: session.id },
          data: { lastSeenAt: now },
        });
      } catch {
        // Non-fatal: idle enforcement still applies on next request.
      }
    }

    // Rotation: reissue token + CSRF after the configured age window.
    const rotateAfterMinutes = Number(
      this.config.get<string>('SESSION_ROTATION_AFTER_MINUTES', '360'),
    );
    if (now.getTime() - createdMs > rotateAfterMinutes * 60 * 1000) {
      try {
        const newRawToken = randomBytes(48).toString('hex');
        const newTokenHash = createHash('sha256').update(newRawToken).digest('hex');
        const newCsrfToken = randomBytes(24).toString('hex');
        await this.prisma.session.update({
          where: { id: session.id },
          data: { tokenHash: newTokenHash, lastSeenAt: now },
        });
        const absolute = session.absoluteExpiresAt ?? session.expiresAt;
        const expires = isLongLived ? absolute : undefined;
        response.cookie(cookieName, newRawToken, this.cookieOptions(expires));
        response.cookie('ch_csrf', newCsrfToken, {
          ...this.cookieOptions(expires),
          httpOnly: false,
        });
      } catch {
        // Non-fatal: existing token remains valid this request.
      }
    }

    return true;
  }
}
