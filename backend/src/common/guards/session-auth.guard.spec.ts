import { UnauthorizedException } from '@nestjs/common';
import { SessionAuthGuard } from './session-auth.guard';

function fakeConfig(values: Record<string, string> = {}) {
  return {
    get: jest.fn((key: string, def?: string) => values[key] ?? def),
  } as any;
}

function fakeSession(overrides: Record<string, unknown> = {}) {
  const now = new Date();
  return {
    id: 'sess-1',
    expiresAt: new Date(now.getTime() + 12 * 3600e3),
    absoluteExpiresAt: new Date(now.getTime() + 12 * 3600e3),
    revokedAt: null,
    createdAt: now,
    lastSeenAt: now,
    user: {
      id: 'u-1',
      username: 'admin01',
      fullName: 'Admin',
      email: null,
      isActive: true,
      mustChangePassword: false,
      totpEnabled: false,
      deletedAt: null,
      userRoles: [{ role: { code: 'SUPER_ADMIN', rolePermissions: [] } }],
    },
    ...overrides,
  };
}

function fakeContext(session: any, updateFn?: jest.Mock) {
  const req: any = { cookies: { ch_sid: 'rawtoken' } };
  const res: any = { cookie: jest.fn() };
  const prisma: any = {
    session: {
      findUnique: jest.fn().mockResolvedValue(session),
      update: updateFn ?? jest.fn().mockResolvedValue({}),
    },
  };
  const context: any = {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  };
  return { context, prisma, req, res };
}

describe('SessionAuthGuard Phase 3 policy', () => {
  it('accepts a fresh session and exposes totpEnabled', async () => {
    const { context, prisma, req } = fakeContext(fakeSession());
    const guard = new SessionAuthGuard(prisma, fakeConfig());
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.user.totpEnabled).toBe(false);
  });

  it('rejects idle-expired sessions', async () => {
    const now = new Date();
    const session = fakeSession({
      createdAt: new Date(now.getTime() - 2 * 3600e3),
      lastSeenAt: new Date(now.getTime() - 31 * 60e3),
      expiresAt: new Date(now.getTime() + 10 * 3600e3),
      absoluteExpiresAt: new Date(now.getTime() + 10 * 3600e3),
    });
    const { context, prisma } = fakeContext(session);
    const guard = new SessionAuthGuard(prisma, fakeConfig({ SESSION_IDLE_MINUTES: '30' }));
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects sessions past the absolute cap even when active', async () => {
    const now = new Date();
    const session = fakeSession({
      absoluteExpiresAt: new Date(now.getTime() - 1000),
      expiresAt: new Date(now.getTime() + 3600e3),
      lastSeenAt: now,
    });
    const { context, prisma } = fakeContext(session);
    const guard = new SessionAuthGuard(prisma, fakeConfig());
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('rotates the token after the rotation window and reissues cookies', async () => {
    const now = new Date();
    const session = fakeSession({
      createdAt: new Date(now.getTime() - 7 * 3600e3),
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + 5 * 3600e3),
      absoluteExpiresAt: new Date(now.getTime() + 5 * 3600e3),
    });
    const update = jest.fn().mockResolvedValue({});
    const { context, prisma, res } = fakeContext(session, update);
    const guard = new SessionAuthGuard(prisma, fakeConfig());
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'sess-1' },
        data: expect.objectContaining({ tokenHash: expect.any(String) }),
      }),
    );
    expect(res.cookie).toHaveBeenCalledWith('ch_sid', expect.any(String), expect.anything());
    expect(res.cookie).toHaveBeenCalledWith('ch_csrf', expect.any(String), expect.anything());
  });
});
