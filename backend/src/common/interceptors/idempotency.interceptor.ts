import {
  CallHandler,
  ConflictException,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, catchError, of, tap, throwError } from 'rxjs';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Idempotency-Key support for money-moving POST endpoints.
 *
 * Semantics:
 *  - No `Idempotency-Key` header -> request proceeds unchanged (backward compatible).
 *  - First request with a key executes; its response is stored for 24h.
 *  - Replay with the same key + same payload returns the stored response
 *    WITHOUT re-executing (prevents double payment / double sale on retry).
 *  - Same key with a DIFFERENT payload -> 409 Conflict.
 *  - Same key while the first attempt is still in flight -> 409 Conflict.
 *  - If the idempotency table does not exist yet (pre-migration deploy),
 *    the interceptor fails OPEN (request proceeds) so old databases keep
 *    working; protection activates once the Phase 1 migration is applied.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<any>> {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();

    const idempotencyKey: string | undefined = request.headers?.['idempotency-key'];
    const userId: string | undefined = request.user?.id;
    if (!idempotencyKey || !userId || request.method !== 'POST') {
      return next.handle();
    }

    const route = `${request.method} ${(request.baseUrl || '')}${request.path || ''}`;
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(request.body ?? {}))
      .digest('hex');

    let existing: any = null;
    try {
      existing = await this.prisma.idempotencyKey.findUnique({
        where: {
          userId_route_idempotencyKey: { userId, route, idempotencyKey },
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2021' || err?.code === 'P2022') {
        return next.handle(); // table/column missing (pre-migration): fail open
      }
      throw err;
    }

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException('Idempotency-Key was already used with a different payload');
      }
      if (existing.statusCode !== null && existing.statusCode !== undefined) {
        response.status(existing.statusCode);
        return of(existing.responseBody ?? {});
      }
      throw new ConflictException('A request with this Idempotency-Key is already in progress');
    }

    let recordId: string;
    try {
      const created = await this.prisma.idempotencyKey.create({
        data: {
          userId,
          route,
          idempotencyKey,
          requestHash,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
      recordId = created.id;
    } catch (err: any) {
      if (err?.code === 'P2021' || err?.code === 'P2022') {
        return next.handle(); // fail open pre-migration
      }
      throw err;
    }

    return next.handle().pipe(
      tap(async (data) => {
        try {
          await this.prisma.idempotencyKey.update({
            where: { id: recordId },
            data: {
              statusCode: response.statusCode || 200,
              responseBody: JSON.parse(JSON.stringify(data ?? {})),
            },
          });
        } catch {
          // Storing the response is best-effort; never fail a completed request.
        }
      }),
      catchError(async (err) => {
        // Failed requests may be retried with the same key.
        try {
          await this.prisma.idempotencyKey.delete({ where: { id: recordId } });
        } catch {
          // best effort
        }
        return throwError(() => err);
      }),
    );
  }
}
