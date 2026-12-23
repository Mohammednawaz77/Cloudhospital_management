import { z } from 'zod';

/**
 * Phase 2: boot-time environment validation.
 *
 * Development stays permissive (local .env boots unchanged); production
 * refuses to start with weak/placeholder secrets or the dev seed password
 * present. Returns the original env merged with parsed defaults so keys
 * owned by other tooling (POSTGRES_*, VITE_*, ...) pass through untouched.
 */

const WEAK_SECRET_MARKERS = [
  'change-me',
  'changeme',
  'example',
  'placeholder',
  'your-',
  'dev-secret',
  'test-secret',
  'secret123',
  'password',
  'letmein',
];

const emptyToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

// Render dashboard env values are often entered uppercase (PRODUCTION,
// TRUE). Normalize enum-like values before validation so hosting UIs
// don't crash the boot; validateEnv merges the normalized values back.
const lowercase = (val: unknown) =>
  typeof val === 'string' ? val.trim().toLowerCase() : val;

const envSchema = z
  .object({
    NODE_ENV: z.preprocess(
      lowercase,
      z.enum(['development', 'test', 'production']).default('development'),
    ),
    DATABASE_URL: z
      .string()
      .min(1, 'DATABASE_URL is required')
      .refine(
        (v) => v.startsWith('postgresql://') || v.startsWith('postgres://'),
        'DATABASE_URL must be a postgresql:// URL',
      ),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    SESSION_SECRET: z.string().optional(),
    SESSION_COOKIE_NAME: z.string().default('ch_sid'),
    SESSION_IDLE_MINUTES: z.coerce.number().int().min(1).default(2880),
    SESSION_ROTATION_AFTER_MINUTES: z.coerce.number().int().min(1).default(360),
    COOKIE_SECURE: z.preprocess(lowercase, z.enum(['true', 'false']).optional()),
    BACKUP_PASSPHRASE: z.string().optional(),
    SEED_DEV_PASSWORD: z.string().optional(),
    LOG_LEVEL: z.preprocess(
      lowercase,
      z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    ),
    SLOW_QUERY_MS: z.coerce.number().int().min(0).default(500),
    SENTRY_DSN: z.preprocess(emptyToUndefined, z.string().url().optional()),
    SENTRY_ENVIRONMENT: z.preprocess(emptyToUndefined, z.string().optional()),
    // Phase 4: OpenAPI document endpoint. Off unless explicitly 'true';
    // even then SUPER_ADMIN session required. Keep off in production.
    OPENAPI_ENABLED: z.preprocess(lowercase, z.enum(['true', 'false']).optional()),
  })
  .passthrough()
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;

    const secret = env.SESSION_SECRET ?? '';
    if (secret.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message:
          'SESSION_SECRET must be at least 32 characters in production',
      });
    }
    const lowered = secret.toLowerCase();
    if (WEAK_SECRET_MARKERS.some((m) => lowered.includes(m))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message: 'SESSION_SECRET looks like a placeholder/weak value',
      });
    }
    if (env.SEED_DEV_PASSWORD) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SEED_DEV_PASSWORD'],
        message:
          'SEED_DEV_PASSWORD must not be set in production (dev seed only)',
      });
    }
    if (env.BACKUP_PASSPHRASE && env.BACKUP_PASSPHRASE.length < 12) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['BACKUP_PASSPHRASE'],
        message: 'BACKUP_PASSPHRASE must be at least 12 characters',
      });
    }
  });

export type ValidatedEnv = z.infer<typeof envSchema>;

export function validateEnv(env: Record<string, unknown>): Record<string, unknown> {
  const parsed = envSchema.parse(env);
  return { ...env, ...parsed };
}
