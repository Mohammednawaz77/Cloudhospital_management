import {
  Body,
  Controller,
  BadRequestException,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { randomBytes } from 'crypto';
import { Request, Response } from 'express';
import { z } from 'zod';
import { AuthService } from './auth.service';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { registerOpenApiRoute } from '../openapi/openapi.registry';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';

const loginSchema = z.object({
  username: z.string().min(2).max(50),
  password: z.string().min(4).max(128),
  rememberMe: z.boolean().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(4).max(128),
  newPassword: z.string().min(8).max(128),
  confirmPassword: z.string().min(8).max(128),
});

const resetPasswordSchema = z.object({
  token: z.string().min(16).max(256),
  newPassword: z.string().min(8).max(128),
});

const totpVerifySchema = z.object({
  challenge: z.string().min(10).max(2048),
  code: z.string().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
  rememberMe: z.boolean().optional(),
});

const totpEnableSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
});

const totpDisableSchema = z.object({
  password: z.string().min(4).max(128),
  code: z.string().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
});

type LoginDto = z.infer<typeof loginSchema>;

function assertTotpRole(user: AuthenticatedUser): void {
  if (!user.roles.includes('SUPER_ADMIN') && !user.roles.includes('ACCOUNTANT')) {
    throw new ForbiddenException(
      'Two-factor authentication is available for SUPER_ADMIN and ACCOUNTANT accounts',
    );
  }
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(
      body.username,
      body.password,
      req.ip,
      req.headers['user-agent'],
      body.rememberMe ?? false,
    );

    // Phase 3: enrolled users get a challenge instead of a session yet.
    if (result.requiresTotp === true) {
      return {
        requiresTotp: true,
        totpChallenge: result.totpChallenge,
        user: result.user,
      };
    }

    this.setAuthCookies(res, result.rawToken, result.csrfToken, result.expiresAt, body.rememberMe ?? false);

    return { user: result.user, csrfToken: result.csrfToken };
  }

  @Post('2fa/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async verifyTotp(
    @Body(new ZodValidationPipe(totpVerifySchema))
    body: z.infer<typeof totpVerifySchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.verifyTotpLogin(
      body.challenge,
      body.code,
      req.ip,
      req.headers['user-agent'],
      body.rememberMe ?? false,
    );
    this.setAuthCookies(res, result.rawToken, result.csrfToken, result.expiresAt, body.rememberMe ?? false);
    return { user: result.user, csrfToken: result.csrfToken };
  }

  @Post('2fa/setup')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  async setupTotp(@CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    assertTotpRole(user);
    return this.authService.setupTotp(user.id, req.ip);
  }

  @Post('2fa/enable')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  async enableTotp(
    @Body(new ZodValidationPipe(totpEnableSchema)) body: z.infer<typeof totpEnableSchema>,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    assertTotpRole(user);
    return this.authService.enableTotp(user.id, body.code, req.ip);
  }

  @Post('2fa/disable')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  async disableTotp(
    @Body(new ZodValidationPipe(totpDisableSchema)) body: z.infer<typeof totpDisableSchema>,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    assertTotpRole(user);
    return this.authService.disableTotp(user.id, body.password, body.code, req.ip);
  }

  private setAuthCookies(
    res: Response,
    rawToken: string,
    csrfToken: string,
    expiresAt: Date,
    rememberMe: boolean,
  ): void {
    const cookieName = this.config.get<string>('SESSION_COOKIE_NAME', 'ch_sid');
    const cookieSecure =
      this.config.get<string>('COOKIE_SECURE', 'false') === 'true';
    const sameSite = this.config.get<'lax' | 'strict' | 'none'>(
      'COOKIE_SAME_SITE',
      cookieSecure ? 'none' : 'lax',
    );
    const baseCookie = {
      httpOnly: true,
      secure: cookieSecure,
      sameSite,
      path: '/',
    } as const;

    if (rememberMe) {
      res.cookie(cookieName, rawToken, { ...baseCookie, expires: expiresAt });
      res.cookie('ch_csrf', csrfToken, {
        httpOnly: false,
        secure: cookieSecure,
        sameSite,
        expires: expiresAt,
        path: '/',
      });
    } else {
      res.cookie(cookieName, rawToken, baseCookie);
      res.cookie('ch_csrf', csrfToken, {
        httpOnly: false,
        secure: cookieSecure,
        sameSite,
        path: '/',
      });
    }
  }

  @Get('csrf')
  getCsrfToken(@Res({ passthrough: true }) res: Response) {
    const csrfToken = randomBytes(24).toString('hex');
    const cookieSecure =
      this.config.get<string>('COOKIE_SECURE', 'false') === 'true';
    const sameSite = this.config.get<'lax' | 'strict' | 'none'>(
      'COOKIE_SAME_SITE',
      cookieSecure ? 'none' : 'lax',
    );
    res.cookie('ch_csrf', csrfToken, {
      httpOnly: false,
      secure: cookieSecure,
      sameSite,
      path: '/',
    });
    return { csrfToken };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logout(user.sessionId, user.id, req.ip);
    const cookieName = this.config.get<string>('SESSION_COOKIE_NAME', 'ch_sid');
    res.clearCookie(cookieName, { path: '/' });
    res.clearCookie('ch_csrf', { path: '/' });
    return { message: 'Logged out successfully' };
  }

  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseGuards(SessionAuthGuard)
  async changePassword(
    @Body(new ZodValidationPipe(changePasswordSchema))
    body: z.infer<typeof changePasswordSchema>,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    if (body.newPassword !== body.confirmPassword) {
      throw new BadRequestException('New password and confirmation do not match');
    }
    return this.authService.changePassword(
      user.id,
      user.sessionId,
      body.currentPassword,
      body.newPassword,
      req.ip,
    );
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema))
    body: z.infer<typeof resetPasswordSchema>,
    @Req() req: Request,
  ) {
    return this.authService.resetPasswordWithToken(
      body.token,
      body.newPassword,
      req.ip,
    );
  }

  @Get('me')
  @UseGuards(SessionAuthGuard)
  async me(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    let csrfToken = req.cookies?.['ch_csrf'];
    if (!csrfToken) {
      csrfToken = randomBytes(24).toString('hex');
      const cookieSecure =
        this.config.get<string>('COOKIE_SECURE', 'false') === 'true';
      const sameSite = this.config.get<'lax' | 'strict' | 'none'>(
        'COOKIE_SAME_SITE',
        cookieSecure ? 'none' : 'lax',
      );
      res.cookie('ch_csrf', csrfToken, {
        httpOnly: false,
        secure: cookieSecure,
        sameSite,
        path: '/',
      });
    }
    return {
      csrfToken,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        roles: user.roles,
        permissions: user.permissions,
        mustChangePassword: user.mustChangePassword,
        totpEnabled: user.totpEnabled ?? false,
      },
    };
  }
}

registerOpenApiRoute({ method: 'post', path: '/auth/login', summary: 'Login (may return a TOTP challenge instead of a session)', tags: ['Auth'], requestSchema: loginSchema, public: true });
registerOpenApiRoute({ method: 'post', path: '/auth/2fa/verify', summary: 'Complete TOTP login challenge', tags: ['Auth'], requestSchema: totpVerifySchema, public: true });
registerOpenApiRoute({ method: 'post', path: '/auth/2fa/setup', summary: 'Start TOTP enrolment (SUPER_ADMIN/ACCOUNTANT)', tags: ['Auth'] });
registerOpenApiRoute({ method: 'post', path: '/auth/2fa/enable', summary: 'Enable TOTP with a verification code', tags: ['Auth'], requestSchema: totpEnableSchema });
registerOpenApiRoute({ method: 'post', path: '/auth/2fa/disable', summary: 'Disable TOTP (password + code required)', tags: ['Auth'], requestSchema: totpDisableSchema });
registerOpenApiRoute({ method: 'get', path: '/auth/csrf', summary: 'Issue CSRF token cookie', tags: ['Auth'], public: true });
registerOpenApiRoute({ method: 'post', path: '/auth/logout', summary: 'Logout and revoke session', tags: ['Auth'] });
registerOpenApiRoute({ method: 'post', path: '/auth/change-password', summary: 'Change own password', tags: ['Auth'], requestSchema: changePasswordSchema });
registerOpenApiRoute({ method: 'post', path: '/auth/reset-password', summary: 'Reset password with token', tags: ['Auth'], requestSchema: resetPasswordSchema, public: true });
registerOpenApiRoute({ method: 'get', path: '/auth/me', summary: 'Current user and permissions', tags: ['Auth'] });
