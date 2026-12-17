import { validateEnv } from './env.validation';

const DEV_URL = 'postgresql://USER:PASSWORD@localhost:5432/cloudhospital';
const STRONG_SECRET = 'x'.repeat(48) + 'A1!';

describe('validateEnv (Phase 2)', () => {
  it('boots in development with minimal env', () => {
    const out = validateEnv({ DATABASE_URL: DEV_URL });
    expect(out.NODE_ENV).toBe('development');
    expect(out.PORT).toBe(3000);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(() => validateEnv({})).toThrow();
  });

  it('rejects a non-postgres DATABASE_URL', () => {
    expect(() => validateEnv({ DATABASE_URL: 'mysql://x' })).toThrow();
  });

  it('refuses production with a short SESSION_SECRET', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: DEV_URL,
        SESSION_SECRET: 'short',
      }),
    ).toThrow();
  });

  it('refuses production with a placeholder SESSION_SECRET', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: DEV_URL,
        SESSION_SECRET: 'change-me-' + 'x'.repeat(40),
      }),
    ).toThrow();
  });

  it('refuses production when SEED_DEV_PASSWORD is set', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: DEV_URL,
        SESSION_SECRET: STRONG_SECRET,
        SEED_DEV_PASSWORD: 'anything',
      }),
    ).toThrow();
  });

  it('accepts production with a strong secret and no seed password', () => {
    const out = validateEnv({
      NODE_ENV: 'production',
      DATABASE_URL: DEV_URL,
      SESSION_SECRET: STRONG_SECRET,
    });
    expect(out.SESSION_SECRET).toBe(STRONG_SECRET);
  });

  it('normalizes uppercase Render-style values (PRODUCTION / TRUE)', () => {
    const out = validateEnv({
      NODE_ENV: 'PRODUCTION',
      DATABASE_URL: DEV_URL,
      SESSION_SECRET: STRONG_SECRET,
      COOKIE_SECURE: 'TRUE',
      LOG_LEVEL: 'Info',
      OPENAPI_ENABLED: 'False',
    });
    expect(out.NODE_ENV).toBe('production');
    expect(out.COOKIE_SECURE).toBe('true');
    expect(out.LOG_LEVEL).toBe('info');
    expect(out.OPENAPI_ENABLED).toBe('false');
  });

  it('passes through unknown keys untouched', () => {
    const out = validateEnv({
      DATABASE_URL: DEV_URL,
      POSTGRES_DB: 'cloudhospital',
      SOME_FUTURE_KEY: 'keep-me',
    });
    expect(out.POSTGRES_DB).toBe('cloudhospital');
    expect(out.SOME_FUTURE_KEY).toBe('keep-me');
  });
});
