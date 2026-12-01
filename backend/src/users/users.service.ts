import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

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
        lastLoginAt: true,
        createdAt: true,
        userRoles: {
          include: {
            role: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });

    return users.map((u) => ({
      ...u,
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
}
