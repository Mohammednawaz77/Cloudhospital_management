import { Injectable, LoggerService } from '@nestjs/common';
import pino from 'pino';

/**
 * Phase 2: structured JSON logging via pino (stdout, one JSON object per
 * line — Docker journald / any log shipper can parse it directly).
 *
 * PHI/secrets defense in depth:
 *  - pino `redact` censors credential-shaped fields wherever they appear.
 *  - Nothing in this codebase logs request/response bodies; the access-log
 *    middleware logs method + path (query string stripped) + status + ms.
 * Level: LOG_LEVEL env (default "info").
 */
@Injectable()
export class AppLoggerService implements LoggerService {
  private readonly logger: pino.Logger;

  constructor(level: string = process.env.LOG_LEVEL || 'info') {
    this.logger = pino({
      level,
      base: { app: 'cloudhospital-api' },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-csrf-token"]',
          'req.headers["set-cookie"]',
          'headers.authorization',
          'headers.cookie',
          'headers["x-csrf-token"]',
          'password',
          '*.password',
          'token',
          '*.token',
          'newPassword',
          '*.newPassword',
          'authorization',
          'cookie',
        ],
        censor: '[REDACTED]',
      },
    });
  }

  child(bindings: Record<string, unknown>): pino.Logger {
    return this.logger.child(bindings);
  }

  /** Access-log entry point used by the request-logging middleware. */
  logAccess(entry: Record<string, unknown>): void {
    const status = Number(entry.statusCode ?? 0);
    const msg = 'request';
    if (status >= 500) this.logger.error(entry, msg);
    else if (status >= 400) this.logger.warn(entry, msg);
    else this.logger.info(entry, msg);
  }

  log(message: unknown, context?: string): void {
    this.logger.info({ context }, this.format(message));
  }

  warn(message: unknown, context?: string): void {
    this.logger.warn({ context }, this.format(message));
  }

  error(message: unknown, stack?: string, context?: string): void {
    if (stack) {
      this.logger.error({ context, err: { stack } }, this.format(message));
    } else {
      this.logger.error({ context }, this.format(message, stack));
    }
  }

  debug(message: unknown, context?: string): void {
    this.logger.debug({ context }, this.format(message));
  }

  verbose(message: unknown, context?: string): void {
    this.logger.trace({ context }, this.format(message));
  }

  private format(message: unknown, maybeContext?: string): string {
    if (typeof message === 'string') return message;
    if (message instanceof Error) return message.message;
    // Nest sometimes passes the context string in the message slot.
    if (maybeContext && typeof maybeContext === 'string') return maybeContext;
    return JSON.stringify(message);
  }
}
