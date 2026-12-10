import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { assertPasswordPolicy } from '../auth/password-policy';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listUsers() {
    const users = await this.prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phone: true,
        isActive: true,
        mustChangePassword: true,
        lastLoginAt: true,
        createdAt: true,
        staff: {
          select: {
            id: true,
            employeeCode: true,
            jobTitle: true,
            department: { select: { id: true, name: true } },
          },
        },
        sessions: {
          where: { revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true },
        },
        userRoles: {
          include: {
            role: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });

    return users.map((u) => ({
      ...u,
      activeSessionsCount: u.sessions.length,
      sessions: undefined,
      roles: u.userRoles.map((ur) => ur.role),
      userRoles: undefined,
    }));
  }

  async listRoles() {
    return this.prisma.role.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
      },
    });
  }

  async createUser(
    input: {
      username: string;
      fullName: string;
      email?: string;
      phone?: string;
      password: string;
      roleCode: string;
      mustChangePassword?: boolean;
    },
    actorId: string,
    ipAddress?: string,
  ) {
    const username = input.username.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { username } });
    if (existing) {
      throw new ConflictException(`Username "${username}" already exists`);
    }

    const role = await this.prisma.role.findUnique({
      where: { code: input.roleCode },
    });
    if (!role) {
      throw new BadRequestException(`Unknown role "${input.roleCode}"`);
    }

    assertPasswordPolicy(input.password, username);

    const passwordHash = await argon2.hash(input.password, {
      type: argon2.argon2id,
    });

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          username,
          fullName: input.fullName.trim(),
          email: input.email?.trim() || null,
          phone: input.phone?.trim() || null,
          passwordHash,
          isActive: true,
          mustChangePassword: input.mustChangePassword ?? true,
        },
      });
      await tx.userRole.create({
        data: { userId: user.id, roleId: role.id },
      });
      return user;
    });

    await this.audit.log({
      userId: actorId,
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: created.id,
      metadata: { username: created.username, roleCode: role.code },
      ipAddress,
    });

    return {
      id: created.id,
      username: created.username,
      fullName: created.fullName,
      email: created.email,
      isActive: created.isActive,
      roles: [{ id: role.id, code: role.code, name: role.name }],
    };
  }

  async updateUserStatus(
    userId: string,
    isActive: boolean,
    actorId: string,
    ipAddress?: string,
  ) {
    if (userId === actorId && !isActive) {
      throw new BadRequestException('You cannot disable your own account');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) {
      throw new NotFoundException('User not found');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.user.update({
        where: { id: userId },
        data: { isActive },
      });
      if (!isActive) {
        await tx.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return res;
    });

    await this.audit.log({
      userId: actorId,
      action: isActive ? 'USER_ENABLED' : 'USER_DISABLED',
      entityType: 'user',
      entityId: userId,
      ipAddress,
    });

    return { id: updated.id, isActive: updated.isActive };
  }

  async deleteUser(
    userId: string,
    actorId: string,
    ipAddress?: string,
  ) {
    if (userId === actorId) {
      throw new BadRequestException('You cannot remove your own account');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) {
      throw new NotFoundException('User not found');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { deletedAt: new Date(), isActive: false },
      });
      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    await this.audit.log({
      userId: actorId,
      action: 'USER_REMOVED',
      entityType: 'user',
      entityId: userId,
      ipAddress,
    });

    return { id: userId, removed: true };
  }

  async issuePasswordResetToken(
    userId: string,
    actorId: string,
    ipAddress?: string,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) {
      throw new NotFoundException('User not found');
    }

    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await this.prisma.$transaction([
      this.prisma.passwordResetToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: new Date() },
      }),
      this.prisma.passwordResetToken.create({
        data: {
          userId,
          tokenHash,
          expiresAt,
          createdById: actorId,
        },
      }),
      this.prisma.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.audit.log({
      userId: actorId,
      action: 'USER_PASSWORD_RESET_ISSUED',
      entityType: 'user',
      entityId: userId,
      metadata: { expiresAt: expiresAt.toISOString() },
      ipAddress,
    });

    return {
      userId,
      username: user.username,
      resetToken: rawToken,
      expiresAt,
    };
  }

  async listUserSessions(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) {
      throw new NotFoundException('User not found');
    }
    return this.prisma.session.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });
  }

  async revokeUserSessions(
    userId: string,
    actorId: string,
    ipAddress?: string,
  ) {
    if (userId === actorId) {
      throw new BadRequestException('Use logout to end your own current session');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) {
      throw new NotFoundException('User not found');
    }
    const res = await this.prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.audit.log({
      userId: actorId,
      action: 'USER_SESSIONS_REVOKED',
      entityType: 'user',
      entityId: userId,
      metadata: { revokedCount: res.count },
      ipAddress,
    });

    return { userId, revokedCount: res.count };
  }

  async getUserActivity(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt) {
      throw new NotFoundException('User not found');
    }
    return this.prisma.auditLog.findMany({
      where: {
        OR: [{ userId }, { entityType: 'user', entityId: userId }],
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        metadata: true,
        ipAddress: true,
        createdAt: true,
      },
    });
  }
}
