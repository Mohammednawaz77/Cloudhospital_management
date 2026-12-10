import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { assertPasswordPolicy } from './password-policy';
import {
  buildOtpAuthUrl,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  verifyTotp,
} from './totp';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  async login(
    username: string,
    password: string,
    ipAddress?: string,
    userAgent?: string,
    rememberMe = false,
  ) {
    const normalizedUsername = username.trim().toLowerCase();

    const user = await this.prisma.user.findUnique({
      where: { username: normalizedUsername },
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
    });

    if (!user || !user.isActive || user.deletedAt !== null) {
      await this.audit.log({
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        metadata: { username: normalizedUsername, reason: 'invalid_or_inactive' },
        ipAddress,
      });
      throw new UnauthorizedException('Invalid username or password');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await this.audit.log({
        userId: user.id,
        action: 'AUTH_LOGIN_LOCKED',
        entityType: 'user',
        entityId: user.id,
        ipAddress,
      });
      throw new UnauthorizedException(
        'Account temporarily locked due to repeated failed login attempts. Try again later.',
      );
    }

    const passwordValid = await argon2.verify(user.passwordHash, password);
    if (!passwordValid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: nextAttempts,
          lockedUntil: shouldLock
            ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000)
            : null,
        },
      });
      await this.audit.log({
        userId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        entityId: user.id,
        metadata: { reason: 'bad_password', attempts: nextAttempts, locked: shouldLock },
        ipAddress,
      });
      throw new UnauthorizedException('Invalid username or password');
    }

    // Phase 3: second factor for enrolled users. Enrolment is role-gated
    // (SUPER_ADMIN / ACCOUNTANT) at setup time; any enrolled user is then
    // challenged here instead of receiving a session immediately.
    if (user.totpEnabled && user.totpSecret) {
      await this.audit.log({
        userId: user.id,
        action: 'AUTH_2FA_REQUIRED',
        entityType: 'user',
        entityId: user.id,
        ipAddress,
      });
      return {
        requiresTotp: true as const,
        totpChallenge: this.issueTotpChallenge(user.id),
        user: {
          id: user.id,
          username: user.username,
          roles: user.userRoles.map((ur) => ur.role.code),
        },
      };
    }

    const { rawToken, csrfToken, expiresAt } = await this.createSession(
      user.id,
      ipAddress,
      userAgent,
      rememberMe,
    );

    await this.audit.log({
      userId: user.id,
      action: 'AUTH_LOGIN',
      entityType: 'user',
      entityId: user.id,
      ipAddress,
    });

    const roles = user.userRoles.map((ur) => ur.role.code);
    const permissions = Array.from(
      new Set(
        user.userRoles.flatMap((ur) =>
          ur.role.rolePermissions.map((rp) => rp.permission.code),
        ),
      ),
    );

    return {
      requiresTotp: false as const,
      rawToken,
      csrfToken,
      expiresAt,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        roles,
        permissions,
        mustChangePassword: user.mustChangePassword,
        totpEnabled: user.totpEnabled,
      },
    };
  }

  private async createSession(
    userId: string,
    ipAddress?: string,
    userAgent?: string,
    rememberMe = false,
  ) {
    const rawToken = randomBytes(48).toString('hex');
    const csrfToken = randomBytes(24).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const ttlHours = rememberMe
      ? Number(this.config.get<string>('REMEMBER_TTL_HOURS', '720'))
      : Number(this.config.get<string>('SESSION_TTL_HOURS', '12'));
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000);

    await this.prisma.$transaction([
      this.prisma.session.create({
        data: {
          userId,
          tokenHash,
          ipAddress: ipAddress ?? null,
          userAgent: userAgent?.slice(0, 512) ?? null,
          expiresAt,
          lastSeenAt: now,
          absoluteExpiresAt: expiresAt,
        },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: {
          lastLoginAt: now,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      }),
    ]);

    return { rawToken, csrfToken, expiresAt };
  }

  // ---- Phase 3 TOTP 2FA -------------------------------------------------

  private totpSigningSecret(): string {
    const secret = this.config.get<string>('SESSION_SECRET');
    if (!secret) {
      throw new UnauthorizedException('Two-factor authentication is unavailable');
    }
    return secret;
  }

  private issueTotpChallenge(userId: string): string {
    const payload = Buffer.from(
      JSON.stringify({
        uid: userId,
        exp: Date.now() + 5 * 60 * 1000,
        nonce: randomBytes(8).toString('hex'),
      }),
    ).toString('base64url');
    const sig = createHmac('sha256', this.totpSigningSecret())
      .update(payload)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  private parseTotpChallenge(challenge: string): string {
    const parts = challenge.split('.');
    if (parts.length !== 2) throw new UnauthorizedException('Invalid verification session');
    const [payload, sig] = parts;
    const expected = createHmac('sha256', this.totpSigningSecret())
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Invalid verification session');
    }
    let parsed: { uid?: string; exp?: number };
    try {
      parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      throw new UnauthorizedException('Invalid verification session');
    }
    if (!parsed.uid || !parsed.exp || parsed.exp <= Date.now()) {
      throw new UnauthorizedException('Verification session expired. Please sign in again.');
    }
    return parsed.uid;
  }

  async verifyTotpLogin(
    challenge: string,
    code: string,
    ipAddress?: string,
    userAgent?: string,
    rememberMe = false,
  ) {
    const userId = this.parseTotpChallenge(challenge);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: { include: { permission: true } },
              },
            },
          },
        },
      },
    });
    if (!user || !user.isActive || user.deletedAt !== null || !user.totpEnabled || !user.totpSecret) {
      throw new UnauthorizedException('Invalid verification session');
    }

    let secret: string;
    try {
      secret = decryptTotpSecret(user.totpSecret, this.totpSigningSecret());
    } catch {
      throw new UnauthorizedException('Two-factor authentication is unavailable');
    }
    if (!verifyTotp(secret, code)) {
      await this.audit.log({
        userId: user.id,
        action: 'AUTH_2FA_FAILED',
        entityType: 'user',
        entityId: user.id,
        ipAddress,
      });
      throw new UnauthorizedException('Invalid verification code');
    }

    await this.audit.log({
      userId: user.id,
      action: 'AUTH_2FA_VERIFIED',
      entityType: 'user',
      entityId: user.id,
      ipAddress,
    });

    const { rawToken, csrfToken, expiresAt } = await this.createSession(
      user.id,
      ipAddress,
      userAgent,
      rememberMe,
    );

    await this.audit.log({
      userId: user.id,
      action: 'AUTH_LOGIN',
      entityType: 'user',
      entityId: user.id,
      ipAddress,
    });

    const roles = user.userRoles.map((ur) => ur.role.code);
    const permissions = Array.from(
      new Set(
        user.userRoles.flatMap((ur) =>
          ur.role.rolePermissions.map((rp) => rp.permission.code),
        ),
      ),
    );

    return {
      requiresTotp: false as const,
      rawToken,
      csrfToken,
      expiresAt,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        roles,
        permissions,
        mustChangePassword: user.mustChangePassword,
        totpEnabled: user.totpEnabled,
      },
    };
  }

  async setupTotp(userId: string, ipAddress?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User account is not active');

    const secret = generateTotpSecret();
    const encrypted = encryptTotpSecret(secret, this.totpSigningSecret());
    await this.prisma.user.update({
      where: { id: userId },
      data: { totpSecret: encrypted },
    });

    await this.audit.log({
      userId,
      action: 'AUTH_2FA_SETUP_STARTED',
      entityType: 'user',
      entityId: userId,
      ipAddress,
    });

    return { secret, otpauthUrl: buildOtpAuthUrl(secret, user.username) };
  }

  async enableTotp(userId: string, code: string, ipAddress?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.totpSecret) {
      throw new BadRequestException('Start two-factor setup first');
    }
    const secret = decryptTotpSecret(user.totpSecret, this.totpSigningSecret());
    if (!verifyTotp(secret, code)) {
      throw new BadRequestException('Invalid verification code');
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { totpEnabled: true },
    });
    await this.audit.log({
      userId,
      action: 'AUTH_2FA_ENABLED',
      entityType: 'user',
      entityId: userId,
      ipAddress,
    });
    return { message: 'Two-factor authentication enabled' };
  }

  async disableTotp(userId: string, password: string, code: string, ipAddress?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive || user.deletedAt !== null) {
      throw new UnauthorizedException('User account is not active');
    }
    const valid = await argon2.verify(user.passwordHash, password);
    if (!valid) throw new UnauthorizedException('Current password is incorrect');

    if (user.totpEnabled) {
      if (!user.totpSecret) throw new BadRequestException('Two-factor state inconsistent');
      const secret = decryptTotpSecret(user.totpSecret, this.totpSigningSecret());
      if (!verifyTotp(secret, code)) {
        throw new BadRequestException('Invalid verification code');
      }
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { totpEnabled: false, totpSecret: null },
    });
    await this.audit.log({
      userId,
      action: 'AUTH_2FA_DISABLED',
      entityType: 'user',
      entityId: userId,
      ipAddress,
    });
    return { message: 'Two-factor authentication disabled' };
  }

  async changePassword(
    userId: string,
    sessionId: string,
    currentPassword: string,
    newPassword: string,
    ipAddress?: string,
  ) {
    if (currentPassword === newPassword) {
      throw new BadRequestException('New password must differ from current password');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive || user.deletedAt !== null) {
      throw new UnauthorizedException('User account is not active');
    }

    const valid = await argon2.verify(user.passwordHash, currentPassword);
    if (!valid) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    assertPasswordPolicy(newPassword, user.username);

    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash, mustChangePassword: false },
      }),
      this.prisma.session.updateMany({
        where: { userId, id: { not: sessionId }, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.audit.log({
      userId,
      action: 'AUTH_PASSWORD_CHANGED',
      entityType: 'user',
      entityId: userId,
      ipAddress,
    });

    return { message: 'Password updated successfully' };
  }

  async resetPasswordWithToken(
    rawToken: string,
    newPassword: string,
    ipAddress?: string,
  ) {
    const tokenHash = createHash('sha256').update(rawToken.trim()).digest('hex');
    const resetRecord = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !resetRecord ||
      resetRecord.usedAt !== null ||
      resetRecord.expiresAt <= new Date() ||
      !resetRecord.user ||
      !resetRecord.user.isActive ||
      resetRecord.user.deletedAt !== null
    ) {
      throw new BadRequestException('Reset token is invalid or has expired');
    }

    assertPasswordPolicy(newPassword, resetRecord.user.username);

    const passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
    const now = new Date();

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: resetRecord.userId },
        data: {
          passwordHash,
          mustChangePassword: false,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      }),
      this.prisma.passwordResetToken.update({
        where: { id: resetRecord.id },
        data: { usedAt: now },
      }),
      this.prisma.session.updateMany({
        where: { userId: resetRecord.userId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);

    await this.audit.log({
      userId: resetRecord.userId,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      entityType: 'user',
      entityId: resetRecord.userId,
      ipAddress,
    });

    return { message: 'Password has been reset. You may now sign in.' };
  }

  async logout(sessionId: string, userId: string, ipAddress?: string) {
    await this.prisma.session.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });

    await this.audit.log({
      userId,
      action: 'AUTH_LOGOUT',
      entityType: 'session',
      entityId: sessionId,
      ipAddress,
    });
  }
}
