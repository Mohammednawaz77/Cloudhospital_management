import { assertPasswordPolicy } from './password-policy';

describe('assertPasswordPolicy (Phase 3)', () => {
  it('accepts a strong password', () => {
    expect(() =>
      assertPasswordPolicy('Tr7!wqZp9#Lm2x', 'doctor01'),
    ).not.toThrow();
  });

  it('accepts a long mixed-class passphrase-style password', () => {
    expect(() =>
      assertPasswordPolicy('Cl0ud!Hosp#Dev2026x', 'admin01'),
    ).not.toThrow();
  });

  it('rejects short passwords', () => {
    expect(() => assertPasswordPolicy('Aa1!xYz', 'doctor01')).toThrow(/12 characters/);
  });

  it('rejects single-class passwords', () => {
    expect(() => assertPasswordPolicy('abcdefghijkl', 'doctor01')).toThrow(/mix of at least 3/);
  });

  it('rejects common/breached passwords', () => {
    expect(() => assertPasswordPolicy('Password123', 'doctor01')).toThrow(/commonly used/);
  });

  it('rejects passwords containing the username', () => {
    expect(() => assertPasswordPolicy('xDoctor01!9zz', 'doctor01')).toThrow(/username/);
  });
});
