import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';
import { Request } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const EXEMPT_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/reset-password',
  '/api/v1/auth/2fa/verify',
]);

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      return true;
    }

    const path = (req.originalUrl || req.url || '').split('?')[0];
    if (EXEMPT_PATHS.has(path)) {
      return true;
    }

    const sessionCookieName = this.config.get<string>('SESSION_COOKIE_NAME', 'ch_sid');
    const hasSessionCookie = Boolean(req.cookies?.[sessionCookieName]);
    if (!hasSessionCookie) {
      // Unauthenticated requests will be rejected by SessionAuthGuard with 401
      return true;
    }

    const cookieToken = req.cookies?.['ch_csrf'];
    const headerToken = req.headers['x-csrf-token'];

    if (
      typeof cookieToken !== 'string' ||
      typeof headerToken !== 'string' ||
      cookieToken.length < 16 ||
      cookieToken.length !== headerToken.length
    ) {
      throw new ForbiddenException('Invalid or missing CSRF token');
    }

    const a = Buffer.from(cookieToken, 'utf8');
    const b = Buffer.from(headerToken, 'utf8');
    if (!timingSafeEqual(a, b)) {
      throw new ForbiddenException('CSRF token mismatch');
    }

    return true;
  }
}
