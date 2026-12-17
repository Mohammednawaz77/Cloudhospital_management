import { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { AppLoggerService } from './app-logger.service';

/**
 * Phase 2: request IDs + access logging.
 *
 * - Honors a well-formed inbound `x-request-id`, else mints a UUID.
 * - Echoes it back on the response and attaches `req.id` (used by the
 *   exception filter / Sentry capture for correlation).
 * - Logs method, path WITHOUT query string (search terms can contain
 *   patient names), status, duration. Never bodies or headers.
 */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function requestLoggingMiddleware(logger: AppLoggerService) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const inbound = req.headers['x-request-id'];
    const requestId =
      typeof inbound === 'string' && REQUEST_ID_PATTERN.test(inbound)
        ? inbound
        : randomUUID();

    (req as Request & { id: string }).id = requestId;
    res.setHeader('x-request-id', requestId);

    const startedAt = Date.now();
    res.on('finish', () => {
      const pathOnly = (req.originalUrl || req.url || '').split('?')[0];
      logger.logAccess({
        requestId,
        method: req.method,
        path: pathOnly,
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt,
      });
    });

    next();
  };
}
