import { ConflictException } from '@nestjs/common';
import { of } from 'rxjs';
import { IdempotencyInterceptor } from './idempotency.interceptor';

function mockContext(overrides: { headers?: any; body?: any; user?: any } = {}) {
  const response = { statusCode: 200, status: jest.fn() };
  const request: any = {
    method: 'POST',
    baseUrl: '/api/v1/billing',
    path: '/payments',
    headers: overrides.headers ?? {},
    body: overrides.body ?? { invoiceId: 'inv-1', amount: 100 },
    user: overrides.user ?? { id: 'user-1' },
  };
  const context: any = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  };
  return { context, response, request };
}

describe('IdempotencyInterceptor', () => {
  const next: any = { handle: jest.fn(() => of({ id: 'pay-1' })) };

  beforeEach(() => jest.clearAllMocks());

  it('passes through unchanged when no Idempotency-Key header is present', async () => {
    const prisma: any = {};
    const interceptor = new IdempotencyInterceptor(prisma);
    const { context } = mockContext();
    const result = await interceptor.intercept(context, next);
    expect(next.handle).toHaveBeenCalledTimes(1);
    await expect(result.toPromise()).resolves.toEqual({ id: 'pay-1' });
  });

  it('replays the stored response for the same key + payload without re-executing', async () => {
    const storedBody = { id: 'pay-1', amount: 100 };
    const prisma: any = {
      idempotencyKey: {
        findUnique: jest.fn().mockResolvedValue({
          requestHash: require('crypto')
            .createHash('sha256')
            .update(JSON.stringify({ invoiceId: 'inv-1', amount: 100 }))
            .digest('hex'),
          statusCode: 201,
          responseBody: storedBody,
        }),
      },
    };
    const interceptor = new IdempotencyInterceptor(prisma);
    const { context, response } = mockContext({ headers: { 'idempotency-key': 'key-1' } });
    const result = await interceptor.intercept(context, next);
    expect(next.handle).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(201);
    await expect(result.toPromise()).resolves.toEqual(storedBody);
  });

  it('rejects key reuse with a different payload (409)', async () => {
    const prisma: any = {
      idempotencyKey: {
        findUnique: jest.fn().mockResolvedValue({
          requestHash: 'deadbeef',
          statusCode: 201,
          responseBody: {},
        }),
      },
    };
    const interceptor = new IdempotencyInterceptor(prisma);
    const { context } = mockContext({ headers: { 'idempotency-key': 'key-1' } });
    await expect(interceptor.intercept(context, next)).rejects.toThrow(ConflictException);
    expect(next.handle).not.toHaveBeenCalled();
  });

  it('rejects a key whose first attempt is still in flight (409)', async () => {
    const prisma: any = {
      idempotencyKey: {
        findUnique: jest.fn().mockResolvedValue({
          requestHash: require('crypto')
            .createHash('sha256')
            .update(JSON.stringify({ invoiceId: 'inv-1', amount: 100 }))
            .digest('hex'),
          statusCode: null,
          responseBody: null,
        }),
      },
    };
    const interceptor = new IdempotencyInterceptor(prisma);
    const { context } = mockContext({ headers: { 'idempotency-key': 'key-1' } });
    await expect(interceptor.intercept(context, next)).rejects.toThrow(ConflictException);
  });

  it('fails open when the idempotency table does not exist yet (P2021)', async () => {
    const err: any = new Error('table missing');
    err.code = 'P2021';
    const prisma: any = {
      idempotencyKey: { findUnique: jest.fn().mockRejectedValue(err) },
    };
    const interceptor = new IdempotencyInterceptor(prisma);
    const { context } = mockContext({ headers: { 'idempotency-key': 'key-1' } });
    const result = await interceptor.intercept(context, next);
    expect(next.handle).toHaveBeenCalledTimes(1);
    await expect(result.toPromise()).resolves.toEqual({ id: 'pay-1' });
  });
});
