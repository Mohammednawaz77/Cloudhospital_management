import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import * as argon2 from 'argon2';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { DashboardService } from '../dashboard/dashboard.service';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';

describe('Phase 2: Auth, RBAC, CSRF & Role Dashboards', () => {
  const mockConfig = {
    get: jest.fn((key: string, def?: string) => {
      if (key === 'SESSION_TTL_HOURS') return '12';
      if (key === 'SESSION_COOKIE_NAME') return 'ch_sid';
      return def;
    }),
  } as unknown as ConfigService;

  const mockAudit = {
    log: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('AuthService', () => {
    it('locks account after 5 failed login attempts and rejects login while locked', async () => {
      const passwordHash = await argon2.hash('CorrectPass123!', { type: argon2.argon2id });
      const userRecord = {
        id: 'u-1',
        username: 'reception01',
        fullName: 'Priya Nair',
        email: null,
        passwordHash,
        isActive: true,
        mustChangePassword: false,
        failedLoginAttempts: 4,
        lockedUntil: null as Date | null,
        deletedAt: null,
        userRoles: [{ role: { code: 'RECEPTIONIST', rolePermissions: [] } }],
      };

      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue(userRecord),
          update: jest.fn().mockResolvedValue(userRecord),
        },
      } as any;

      const authService = new AuthService(prisma, mockConfig, mockAudit as any);

      await expect(authService.login('reception01', 'WrongPass!', '127.0.0.1')).rejects.toThrow(
        UnauthorizedException,
      );
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'u-1' },
          data: expect.objectContaining({
            failedLoginAttempts: 5,
            lockedUntil: expect.any(Date),
          }),
        }),
      );

      // Now simulate locked user
      userRecord.lockedUntil = new Date(Date.now() + 60_000);
      await expect(authService.login('reception01', 'CorrectPass123!', '127.0.0.1')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('validates single-use password reset token and revokes sessions', async () => {
      const rawToken = 'a'.repeat(64);
      const tokenHash = createHash('sha256').update(rawToken).digest('hex');

      const prisma = {
        passwordResetToken: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'prt-1',
            userId: 'u-2',
            tokenHash,
            expiresAt: new Date(Date.now() + 60_000),
            usedAt: null,
            user: { id: 'u-2', isActive: true, deletedAt: null },
          }),
          update: jest.fn().mockResolvedValue({}),
        },
        user: { update: jest.fn().mockResolvedValue({}) },
        session: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
        $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
      } as any;

      const authService = new AuthService(prisma, mockConfig, mockAudit as any);
      const res = await authService.resetPasswordWithToken(rawToken, 'NewSecurePass123!', '127.0.0.1');

      expect(res.message).toContain('Password has been reset');
      expect(prisma.passwordResetToken.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'prt-1' },
          data: { usedAt: expect.any(Date) },
        }),
      );
      expect(prisma.session.updateMany).toHaveBeenCalled();
    });
  });

  describe('UsersService', () => {
    it('creates employee with Argon2id hash and mustChangePassword=true by default', async () => {
      const createdUser = {
        id: 'u-new',
        username: 'nurse01',
        fullName: 'Sunita Deshmukh',
        email: 'nurse01@cloudhospital.local',
        isActive: true,
        mustChangePassword: true,
      };
      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue(createdUser),
        },
        role: {
          findUnique: jest.fn().mockResolvedValue({ id: 'r-nurse', code: 'WARD_NURSE', name: 'Ward/Nursing Staff' }),
        },
        userRole: { create: jest.fn().mockResolvedValue({}) },
        $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(prisma)),
      } as any;

      const usersService = new UsersService(prisma, mockAudit as any);
      const res = await usersService.createUser(
        {
          username: 'nurse01',
          fullName: 'Sunita Deshmukh',
          email: 'nurse01@cloudhospital.local',
          password: 'TempPassword123!',
          roleCode: 'WARD_NURSE',
        },
        'admin-1',
        '127.0.0.1',
      );

      expect(res.username).toBe('nurse01');
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ mustChangePassword: true }),
        }),
      );
    });
  });

  describe('CsrfGuard & PermissionsGuard', () => {
    it('blocks authenticated POST without matching X-CSRF-Token and allows valid token', () => {
      const guard = new CsrfGuard(mockConfig);
      const makeCtx = (headers: Record<string, string>) =>
        ({
          switchToHttp: () => ({
            getRequest: () => ({
              method: 'POST',
              originalUrl: '/api/v1/users',
              cookies: { ch_sid: 'session-tok', ch_csrf: 'valid_csrf_token_1234' },
              headers,
            }),
          }),
        }) as unknown as ExecutionContext;

      expect(() => guard.canActivate(makeCtx({}))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(makeCtx({ 'x-csrf-token': 'wrong_csrf_token_1234' }))).toThrow(
        ForbiddenException,
      );
      expect(guard.canActivate(makeCtx({ 'x-csrf-token': 'valid_csrf_token_1234' }))).toBe(true);
    });

    it('enforces backend permissions with 403 ForbiddenException', () => {
      const reflector = {
        getAllAndOverride: jest.fn().mockReturnValue(['users:manage']),
      } as unknown as Reflector;
      const guard = new PermissionsGuard(reflector);

      const ctx = {
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({
          getRequest: () => ({
            user: { permissions: ['patients:read'] },
          }),
        }),
      } as unknown as ExecutionContext;

      expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    });
  });

  describe('DashboardService (9 distinct role dashboards)', () => {
    const makePrismaMock = () => {
      const zeroAgg = Promise.resolve({ _sum: { amount: 0, totalAmount: 0 }, _count: { id: 0 } });
      return {
        patient: { count: jest.fn().mockResolvedValue(10) },
        appointment: { count: jest.fn().mockResolvedValue(4), findMany: jest.fn().mockResolvedValue([]) },
        consultation: { count: jest.fn().mockResolvedValue(2) },
        encounter: { count: jest.fn().mockResolvedValue(2), findMany: jest.fn().mockResolvedValue([]) },
        admission: { count: jest.fn().mockResolvedValue(3), findMany: jest.fn().mockResolvedValue([]) },
        bed: { count: jest.fn().mockResolvedValue(7) },
        ward: { findMany: jest.fn().mockResolvedValue([]) },
        user: { count: jest.fn().mockResolvedValue(9) },
        doctor: {
          count: jest.fn().mockResolvedValue(2),
          findFirst: jest.fn().mockResolvedValue({
            id: 'doc-1',
            specialization: 'General Medicine',
            staff: { firstName: 'Ananya', lastName: 'Rao' },
            department: { name: 'General Medicine' },
          }),
        },
        payment: { aggregate: jest.fn().mockReturnValue(zeroAgg), findMany: jest.fn().mockResolvedValue([]) },
        refund: { aggregate: jest.fn().mockReturnValue(zeroAgg) },
        invoice: { count: jest.fn().mockResolvedValue(1), findMany: jest.fn().mockResolvedValue([]) },
        auditLog: { findMany: jest.fn().mockResolvedValue([]) },
        department: { findMany: jest.fn().mockResolvedValue([]) },
        labOrder: { count: jest.fn().mockResolvedValue(2), findMany: jest.fn().mockResolvedValue([]) },
        labResult: { count: jest.fn().mockResolvedValue(1), findMany: jest.fn().mockResolvedValue([]) },
        labVerification: { count: jest.fn().mockResolvedValue(1) },
        labTest: { count: jest.fn().mockResolvedValue(5) },
        prescription: { count: jest.fn().mockResolvedValue(2), findMany: jest.fn().mockResolvedValue([]) },
        pharmacySale: { aggregate: jest.fn().mockReturnValue(zeroAgg) },
        medicineBatch: { count: jest.fn().mockResolvedValue(1), findMany: jest.fn().mockResolvedValue([]) },
        medicine: { findMany: jest.fn().mockResolvedValue([]) },
        purchaseOrder: { count: jest.fn().mockResolvedValue(1) },
        stockMovement: { findMany: jest.fn().mockResolvedValue([]) },
      } as any;
    };

    const roles = [
      'SUPER_ADMIN',
      'RECEPTIONIST',
      'DOCTOR',
      'LAB_TECHNICIAN',
      'LAB_ADMIN',
      'PHARMACIST',
      'INVENTORY_MANAGER',
      'ACCOUNTANT',
      'WARD_NURSE',
    ];

    it('returns a distinct dashboard title and KPIs for each of the 9 roles', async () => {
      const service = new DashboardService(makePrismaMock());
      const titles = new Set<string>();

      for (const role of roles) {
        const user: AuthenticatedUser = {
          id: 'u-test',
          username: role.toLowerCase(),
          fullName: role,
          email: null,
          roles: [role],
          permissions: ['dashboard:read'],
          sessionId: 's-1',
          mustChangePassword: false,
        };
        const dash = await service.getRoleDashboard(user, '2026-12-02');
        expect(dash.roleCode).toBe(role);
        expect(dash.kpis.length).toBeGreaterThan(0);
        titles.add(dash.title);
      }

      expect(titles.size).toBe(9);
    });
  });
});
