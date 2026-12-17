const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function istDayBounds(now: Date = new Date()): { start: Date; end: Date } {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const startUtcMs =
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS;
  return { start: new Date(startUtcMs), end: new Date(startUtcMs + DAY_MS) };
}

/**
 * Phase 4: IST calendar-day bounds for a date/datetime input, with an
 * INCLUSIVE end (23:59:59.999 IST) matching the codebase's prevalent
 * `gte: start, lte: end` query pattern. A 'YYYY-MM-DD' string parses as UTC
 * midnight (= 05:30 IST same date), so it resolves to that IST calendar day.
 * On an Asia/Kolkata server this is identical to local setHours(0/23:59:59)
 * logic; on a UTC server (VPS) it stays IST-correct.
 */
export function istDayBoundsInclusive(input: Date | string): { start: Date; end: Date } {
  const instant = typeof input === 'string' ? new Date(input) : input;
  const { start } = istDayBounds(instant);
  return { start, end: new Date(start.getTime() + DAY_MS - 1) };
}

/** IST calendar date key ('YYYY-MM-DD') for an instant or date string. */
export function istDateKey(input: Date | string): string {
  const instant = typeof input === 'string' ? new Date(input) : input;
  const ist = new Date(instant.getTime() + IST_OFFSET_MS);
  return ist.toISOString().slice(0, 10);
}

/** Start (00:00 IST) of the IST day containing `now`. */
export function istTodayStart(now: Date = new Date()): Date {
  return istDayBounds(now).start;
}

/**
 * Indian financial year (1 Apr – 31 Mar, IST) bounds and label ('2026-27').
 * Logic only — NOT wired into document numbering (frozen formats).
 */
export function indianFinancialYearBounds(input: Date | string): {
  start: Date;
  endExclusive: Date;
  label: string;
} {
  const instant = typeof input === 'string' ? new Date(input) : input;
  const ist = new Date(instant.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth(); // 0-based; April = 3
  const fyStartYear = month >= 3 ? year : year - 1;
  const startUtcMs = Date.UTC(fyStartYear, 3, 1) - IST_OFFSET_MS;
  const endUtcMs = Date.UTC(fyStartYear + 1, 3, 1) - IST_OFFSET_MS;
  return {
    start: new Date(startUtcMs),
    endExclusive: new Date(endUtcMs),
    label: `${fyStartYear}-${String((fyStartYear + 1) % 100).padStart(2, '0')}`,
  };
}
