import * as Sentry from '@sentry/node';

/**
 * Phase 2: Sentry error reporting — scrubbed and opt-in.
 *
 * - No-op unless SENTRY_DSN is set (dev/local never phone home).
 * - `sendDefaultPii: false`; scrubEvent additionally strips request data,
 *   auth headers/cookies, user PII, `extra`, and breadcrumbs (console
 *   breadcrumbs can contain PHI). Only the error + stack + requestId tag
 *   leave the process.
 */

let initialized = false;

const SENSITIVE_HEADERS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-csrf-token',
]);

export function scrubSentryEvent(
  event: Sentry.ErrorEvent,
): Sentry.ErrorEvent | null {
  if (event.request) {
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.headers) {
      for (const key of Object.keys(event.request.headers)) {
        if (SENSITIVE_HEADERS.has(key.toLowerCase())) {
          delete event.request.headers[key];
        }
      }
    }
    delete event.request.cookies;
  }
  if (event.user) {
    const user: Sentry.User = { id: event.user.id };
    event.user = user;
  }
  event.extra = {};
  event.breadcrumbs = [];
  return event;
}

export function initSentry(opts: {
  dsn?: string;
  environment?: string;
}): boolean {
  if (!opts.dsn || initialized) return initialized;
  Sentry.init({
    dsn: opts.dsn,
    environment: opts.environment || process.env.NODE_ENV || 'development',
    // v10+: no sendDefaultPii option (defaults false); scrubEvent below
    // is the enforcement point regardless.
    tracesSampleRate: 0,
    beforeSend: (event) => scrubSentryEvent(event),
  });
  initialized = true;
  return true;
}

export function isSentryInitialized(): boolean {
  return initialized;
}

export function captureExceptionSafe(
  error: unknown,
  context?: { requestId?: string },
): void {
  if (!initialized) return;
  try {
    Sentry.captureException(error, {
      tags: context?.requestId ? { requestId: context.requestId } : undefined,
    });
  } catch {
    // Observability must never break request handling.
  }
}
