import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AllExceptionsFilter } from './http-exception.filter';

function runFilter(exception: unknown) {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host: any = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ url: '/api/v1/test', method: 'GET' }),
    }),
  };
  new AllExceptionsFilter().catch(exception, host);
  return { statusCode: status.mock.calls[0][0] as number, body: json.mock.calls[0][0] };
}

describe('AllExceptionsFilter additive code (Phase 4)', () => {
  it('adds BAD_REQUEST code and preserves message', () => {
    const { statusCode, body } = runFilter(new BadRequestException('Nope'));
    expect(statusCode).toBe(400);
    expect(body).toMatchObject({ statusCode: 400, message: 'Nope', code: 'BAD_REQUEST' });
  });

  it('preserves Zod validation errors payload and adds code', () => {
    const { body } = runFilter(
      new BadRequestException({
        message: 'Validation failed',
        errors: [{ path: 'amount', message: 'Required' }],
      }),
    );
    expect(body.code).toBe('BAD_REQUEST');
    expect(body.errors).toEqual([{ path: 'amount', message: 'Required' }]);
  });

  it('maps 403/404 to FORBIDDEN/NOT_FOUND', () => {
    expect(runFilter(new ForbiddenException('x')).body.code).toBe('FORBIDDEN');
    expect(runFilter(new NotFoundException('x')).body.code).toBe('NOT_FOUND');
  });

  it('keeps an explicit thrower-provided code', () => {
    const { body } = runFilter(
      new BadRequestException({ code: 'CUSTOM_CODE', message: 'Custom' }),
    );
    expect(body.code).toBe('CUSTOM_CODE');
  });

  it('maps unknown errors to 500 INTERNAL_ERROR with generic message', () => {
    const { statusCode, body } = runFilter(new Error('boom'));
    expect(statusCode).toBe(500);
    expect(body).toMatchObject({
      code: 'INTERNAL_ERROR',
      message: 'An unexpected internal error occurred',
    });
  });
});
