import { BadRequestException } from '@nestjs/common';

/**
 * Phase 3: password policy for credentials being SET (create / change /
 * reset). Login is never policy-checked (existing passwords keep working,
 * but seeded accounts are flagged mustChangePassword and fail this policy
 * only when they try to KEEP a weak value — same-value reuse is already
 * blocked in changePassword).
 *
 * Breached-value check is a local common-password list (no external
 * calls with password material leave the hospital network).
 */
const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', '123456', '12345678', '123456789',
  '1234567890', '111111', '000000', 'qwerty', 'qwerty123', 'abc123',
  'letmein', 'admin', 'admin123', 'administrator', 'welcome', 'welcome1',
  'welcome123', 'hospital', 'hospital1', 'hospital123', 'cloudhospital',
  'cloudhosp', 'doctor', 'doctor123', 'nurse123', 'reception', 'pharmacy',
  'changeme', 'change123', 'secret', 'secret123', 'default', 'default1',
  'test1234', 'test12345', 'demo1234', 'user1234', 'guest123', 'support',
  'support123', 'letmein1', 'iloveyou', 'monkey', 'dragon', 'football',
  'baseball', 'sunshine', 'master', 'shadow', 'superman', 'trustno1',
]);

export function assertPasswordPolicy(password: string, username?: string): void {
  const problems: string[] = [];

  if (password.length < 12) problems.push('at least 12 characters');
  if (password.length > 128) problems.push('at most 128 characters');

  const classes = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ].filter(Boolean).length;
  if (classes < 3) {
    problems.push('a mix of at least 3 of: lowercase, uppercase, digit, symbol');
  }

  const lowered = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lowered)) problems.push('not a commonly used password');
  if (username && username.length >= 3 && lowered.includes(username.toLowerCase())) {
    problems.push('must not contain your username');
  }

  if (problems.length > 0) {
    throw new BadRequestException(
      `Password must include ${problems.join(' and ')}.`,
    );
  }
}
