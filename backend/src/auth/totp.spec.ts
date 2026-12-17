import {
  base32Decode,
  base32Encode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpCode,
  generateTotpSecret,
  verifyTotp,
} from './totp';

const RFC_SECRET_ASCII = '12345678901234567890';
const RFC_SECRET_BASE32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('totp utils (Phase 3)', () => {
  it('base32 round-trips the RFC 4226 seed', () => {
    expect(base32Encode(Buffer.from(RFC_SECRET_ASCII))).toBe(RFC_SECRET_BASE32);
    expect(base32Decode(RFC_SECRET_BASE32).toString()).toBe(RFC_SECRET_ASCII);
  });

  it('matches RFC 6238 SHA-1 test vectors (6-digit truncation)', () => {
    expect(generateTotpCode(RFC_SECRET_BASE32, 59_000)).toBe('287082');
    expect(generateTotpCode(RFC_SECRET_BASE32, 1_111_111_109_000)).toBe('081804');
  });

  it('verifyTotp accepts current step and rejects wrong codes', () => {
    expect(verifyTotp(RFC_SECRET_BASE32, '287082', 59_000)).toBe(true);
    expect(verifyTotp(RFC_SECRET_BASE32, '000000', 59_000)).toBe(false);
    expect(verifyTotp(RFC_SECRET_BASE32, '28708', 59_000)).toBe(false);
  });

  it('generated secrets are 32-char base32 and self-verify', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    const code = generateTotpCode(secret);
    expect(verifyTotp(secret, code)).toBe(true);
  });

  it('encrypt/decrypt round-trips and rejects tampering', () => {
    const stored = encryptTotpSecret(RFC_SECRET_BASE32, 'test-signing-secret');
    expect(stored.startsWith('v1:')).toBe(true);
    expect(decryptTotpSecret(stored, 'test-signing-secret')).toBe(RFC_SECRET_BASE32);
    expect(() => decryptTotpSecret(stored, 'wrong-secret')).toThrow();
    expect(() => decryptTotpSecret('garbage', 'test-signing-secret')).toThrow();
  });
});
