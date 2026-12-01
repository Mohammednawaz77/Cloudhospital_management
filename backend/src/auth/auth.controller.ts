import {
  Body,
  Controller,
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
import { Request, Response } from 'express';
import { z } from 'zod';
import { AuthService } from './auth.service';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';

const loginSchema = z.object({
  username: z.string().min(2).max(50),
  password: z.string().min(4).max(128),
});

type LoginDto = z.infer<typeof loginSchema>;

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
    );

    const cookieName = this.config.get<string>('SESSION_COOKIE_NAME', 'ch_sid');
    const cookieSecure =
      this.config.get<string>('COOKIE_SECURE', 'false') === 'true';

    res.cookie(cookieName, result.rawToken, {
      httpOnly: true,
      secure: cookieSecure,
      sameSite: 'lax',
      expires: result.expiresAt,
      path: '/',
    });

    return { user: result.user };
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
    return { message: 'Logged out successfully' };
  }

  @Get('me')
  @UseGuards(SessionAuthGuard)
  async me(@CurrentUser() user: AuthenticatedUser) {
    return {
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        roles: user.roles,
        permissions: user.permissions,
      },
    };
  }
}
