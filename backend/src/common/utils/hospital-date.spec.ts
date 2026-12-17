import {
  indianFinancialYearBounds,
  istDateKey,
  istDayBounds,
  istDayBoundsInclusive,
  istTodayStart,
} from './hospital-date';

describe('hospital-date IST bounds (Phase 4)', () => {
  it('keeps the IST day open until 18:30:00Z (23:59:59.999 IST)', () => {
    const { start, end } = istDayBounds(new Date('2026-12-10T18:29:59.999Z'));
    expect(start.toISOString()).toBe('2026-12-09T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-12-10T18:30:00.000Z');
  });

  it('rolls to the next IST day at 18:30:00Z (00:00:00 IST)', () => {
    const { start, end } = istDayBounds(new Date('2026-12-10T18:30:00.000Z'));
    expect(start.toISOString()).toBe('2026-12-10T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-12-11T18:30:00.000Z');
  });

  it('resolves a YYYY-MM-DD string to that IST calendar day (inclusive end)', () => {
    const { start, end } = istDayBoundsInclusive('2026-12-10');
    expect(start.toISOString()).toBe('2026-12-09T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-12-10T18:29:59.999Z');
  });

  it('istDateKey rolls over at IST midnight, not UTC midnight', () => {
    expect(istDateKey('2026-12-10T18:29:59.999Z')).toBe('2026-12-10');
    expect(istDateKey('2026-12-10T18:30:00.000Z')).toBe('2026-12-11');
    expect(istDateKey('2026-12-10')).toBe('2026-12-10');
  });

  it('istTodayStart returns the current IST day start', () => {
    expect(istTodayStart(new Date('2026-12-10T01:00:00.000Z')).toISOString()).toBe(
      '2026-12-09T18:30:00.000Z',
    );
  });
});

describe('indianFinancialYearBounds (Phase 4, logic only)', () => {
  it('maps 31 Mar (IST) to the FY ending that day', () => {
    const fy = indianFinancialYearBounds('2027-03-31T23:59:59+05:30');
    expect(fy.label).toBe('2026-27');
    expect(fy.start.toISOString()).toBe('2026-03-31T18:30:00.000Z');
    expect(fy.endExclusive.toISOString()).toBe('2027-03-31T18:30:00.000Z');
  });

  it('maps 1 Apr 00:00 IST to the new FY', () => {
    const fy = indianFinancialYearBounds('2027-04-01T00:00:00+05:30');
    expect(fy.label).toBe('2027-28');
    expect(fy.start.toISOString()).toBe('2027-03-31T18:30:00.000Z');
    expect(fy.endExclusive.toISOString()).toBe('2028-03-31T18:30:00.000Z');
  });

  it('maps mid-year dates to the FY started the previous April', () => {
    expect(indianFinancialYearBounds('2026-12-10T00:00:00.000Z').label).toBe('2026-27');
    expect(indianFinancialYearBounds('2026-01-15T00:00:00.000Z').label).toBe('2025-26');
  });
});
