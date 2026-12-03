jest.mock('pdfkit', () => jest.fn());

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as cookieParser from 'cookie-parser';
import * as request from 'supertest';
import * as argon2 from 'argon2';
import { createHash } from 'crypto';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { AllExceptionsFilter } from '../common/filters/http-exception.filter';

describe('Phase 2 HTTP Integration (Auth, CSRF, RBAC, 401/403)', () => {
  let app: INestApplication;
  let prismaMock: any;

  beforeAll(async () => {
    const adminHash = await argon2.hash('AdminPass123!', { type: argon2.argon2id });
    const recepHash = await argon2.hash('RecepPass123!', { type: argon2.argon2id });

    const sessions = new Map<string, any>();

    const adminUser = {
      id: '11111111-1111-4111-8111-111111111111',
      username: 'admin01',
      fullName: 'Aarav Mehta',
      email: 'admin01@cloudhospital.local',
      passwordHash: adminHash,
      isActive: true,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      deletedAt: null,
      userRoles: [
        {
          role: {
            code: 'SUPER_ADMIN',
            name: 'Super Admin',
            rolePermissions: [
              { permission: { code: 'dashboard:read' } },
              { permission: { code: 'users:manage' } },
              { permission: { code: 'patients:read' } },
            ],
          },
        },
      ],
    };

    const recepUser = {
      id: '22222222-2222-4222-8222-222222222222',
      username: 'reception01',
      fullName: 'Priya Nair',
      email: 'reception01@cloudhospital.local',
      passwordHash: recepHash,
      isActive: true,
      mustChangePassword: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      deletedAt: null,
      userRoles: [
        {
          role: {
            code: 'RECEPTIONIST',
            name: 'Receptionist',
            rolePermissions: [
              { permission: { code: 'dashboard:read' } },
              { permission: { code: 'patients:read' } },
            ],
          },
        },
      ],
    };

    prismaMock = {
      $connect: jest.fn(),
      $disconnect: jest.fn(),
      $transaction: jest.fn(async (arg: any) => {
        if (typeof arg === 'function') return arg(prismaMock);
        return Promise.all(arg);
      }),
      user: {
        findUnique: jest.fn(async ({ where }: any) => {
          const users = [adminUser, recepUser];
          if (where.username) return users.find((u) => u.username === where.username) ?? null;
          if (where.id) return users.find((u) => u.id === where.id) ?? null;
          return null;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const target = [adminUser, recepUser].find((u) => u.id === where.id);
          if (target) Object.assign(target, data);
          return target;
        }),
        count: jest.fn().mockResolvedValue(2),
      },
      session: {
        create: jest.fn(async ({ data }: any) => {
          const sess = { id: `sess-${sessions.size + 1}`, revokedAt: null, ...data };
          sessions.set(data.tokenHash, sess);
          return sess;
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          const s = sessions.get(where.tokenHash);
          if (!s) return null;
          const user = [adminUser, recepUser].find((u) => u.id === s.userId);
          return { ...s, user };
        }),
        update: jest.fn(async ({ where, data }: any) => {
          for (const s of sessions.values()) {
            if (s.id === where.id) Object.assign(s, data);
          }
          return {};
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
      },
      patient: { count: jest.fn().mockResolvedValue(0) },
      appointment: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      encounter: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      admission: { count: jest.fn().mockResolvedValue(0) },
      bed: { count: jest.fn().mockResolvedValue(0) },
      doctor: { count: jest.fn().mockResolvedValue(0) },
      payment: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } }) },
      invoice: { count: jest.fn().mockResolvedValue(0) },
      department: { findMany: jest.fn().mockResolvedValue([]) },
      role: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('returns 401 for unauthenticated protected endpoints', async () => {
    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
    await request(app.getHttpServer()).get('/api/v1/users').expect(401);
  });

  it('enforces CSRF on authenticated state-changing requests and 403 on unauthorized roles', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'reception01', password: 'RecepPass123!' })
      .expect(200);

    expect(loginRes.body.user.mustChangePassword).toBe(true);

    const rawSetCookie = loginRes.headers['set-cookie'];
    const setCookies = Array.isArray(rawSetCookie)
      ? rawSetCookie
      : rawSetCookie
        ? [rawSetCookie]
        : [];
    const sidCookie = setCookies.find((c) => c.startsWith('ch_sid='))!;
    const csrfCookie = setCookies.find((c) => c.startsWith('ch_csrf='))!;
    const csrfValue = csrfCookie.split(';')[0].split('=')[1];
    const cookieHeader = `${sidCookie.split(';')[0]}; ${csrfCookie.split(';')[0]}`;

    // Receptionist cannot access Super Admin /users (403)
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Cookie', cookieHeader)
      .expect(403);

    // State-changing POST without X-CSRF-Token is blocked (403)
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', cookieHeader)
      .expect(403);

    // Receptionist gets Receptionist dashboard
    const dashRes = await request(app.getHttpServer())
      .get('/api/v1/dashboard/summary')
      .set('Cookie', cookieHeader)
      .expect(200);
    expect(dashRes.body.roleCode).toBe('RECEPTIONIST');

    // Valid X-CSRF-Token allows logout (200)
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrfValue)
      .expect(200);
  });
});
