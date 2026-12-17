const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

let inMemoryCsrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  inMemoryCsrfToken = token;
}

function getCookie(name: string): string | null {
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split('=').slice(1).join('=')) : null;
}

export function apiUrl(path: string): string {
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

let sessionRefreshPromise: Promise<boolean> | null = null;

// Dispatched when a non-auth request fails AND the session refresh also
// fails (session truly gone). AuthProvider listens and clears the user
// once, so pages redirect to login instead of spamming 401s on every
// click with a dead session. Throttled: concurrent page loaders would
// otherwise dispatch repeatedly.
export const SESSION_EXPIRED_EVENT = 'ch:session-expired';
let lastSessionExpiredDispatch = 0;

function notifySessionExpired() {
  const now = Date.now();
  if (now - lastSessionExpiredDispatch < 5000) return;
  lastSessionExpiredDispatch = now;
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

export function refreshSession(): Promise<boolean> {
  if (sessionRefreshPromise) return sessionRefreshPromise;
  sessionRefreshPromise = (async () => {
    try {
      const res = await fetch(apiUrl('/auth/me'), { credentials: 'include' });
      if (!res.ok) return false;
      const data = await res.json().catch(() => null);
      const token = getCookie('ch_csrf') || data?.csrfToken || null;
      if (token) setCsrfToken(token);
      return true;
    } catch {
      return false;
    } finally {
      sessionRefreshPromise = null;
    }
  })();
  return sessionRefreshPromise;
}

function isAuthPath(path: string): boolean {
  return path.startsWith('/auth/');
}

// Idempotency-Key reuse: callers pass a logical scope (e.g. one payment
// attempt for one invoice). The same key is re-sent on retries of that
// logical operation so the backend interceptor can de-duplicate; the key
// is dropped after a successful response so the next deliberate operation
// gets a fresh key. Scopes should encode the payload identity (invoice,
// amount, ...) so a changed payload maps to a new scope/key instead of a
// misleading 409.
const idempotencyKeys = new Map<string, string>();

function idempotencyKeyFor(scope: string): string {
  const existing = idempotencyKeys.get(scope);
  if (existing) return existing;
  const key =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  idempotencyKeys.set(scope, key);
  return key;
}

export function clearIdempotencyKey(scope: string): void {
  idempotencyKeys.delete(scope);
}

async function performFetch<T>(
  path: string,
  options: RequestInit,
  isRetry: boolean,
  idempotencyScope?: string,
): Promise<T> {
  const url = apiUrl(path);
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const method = (options.method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = inMemoryCsrfToken || getCookie('ch_csrf');
    if (csrf && !headers.has('X-CSRF-Token')) {
      headers.set('X-CSRF-Token', csrf);
    }
    if (idempotencyScope && !headers.has('Idempotency-Key')) {
      headers.set('Idempotency-Key', idempotencyKeyFor(idempotencyScope));
    }
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const errObj = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
    const msg =
      (typeof errObj.message === 'string' && errObj.message) ||
      (Array.isArray(errObj.message) && errObj.message.join(', ')) ||
      `Request failed with status ${res.status}`;

    const looksLikeCsrf =
      msg.toLowerCase().includes('csrf');
    const sessionFailure =
      res.status === 401 || (res.status === 403 && looksLikeCsrf);

    if (!isRetry && !isAuthPath(path) && sessionFailure) {
      const refreshed = await refreshSession();
      if (refreshed) {
        return performFetch<T>(path, options, true, idempotencyScope);
      }
      notifySessionExpired();
    }

    throw new ApiError(msg, res.status, errObj);
  }

  if (idempotencyScope) clearIdempotencyKey(idempotencyScope);
  return data as T;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  idempotencyScope?: string,
): Promise<T> {
  return performFetch<T>(path, options, false, idempotencyScope);
}
