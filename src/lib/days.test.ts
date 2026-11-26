import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, enteredWithin, weekStart } from './days.js';

describe('addDays', () => {
  it('moves across month and year ends, and backwards', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });
});

describe('daysBetween', () => {
  it('counts calendar days, negative when the second is earlier', () => {
    expect(daysBetween('2026-11-23', '2026-11-26')).toBe(3);
    expect(daysBetween('2026-11-26', '2026-11-23')).toBe(-3);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });
});

describe('weekStart', () => {
  it('returns the Monday of the week (weeks run Monday to Sunday)', () => {
    expect(weekStart('2026-11-23')).toBe('2026-11-23'); // Monday
    expect(weekStart('2026-11-26')).toBe('2026-11-23'); // Thursday
    expect(weekStart('2026-11-29')).toBe('2026-11-23'); // Sunday
    expect(weekStart('2026-11-30')).toBe('2026-11-30'); // next Monday
  });
});

describe('enteredWithin (the 3-day points rule)', () => {
  // New York is UTC-5 in November.
  it('accepts an entry made on the day or up to the end of the third day after, New York time', () => {
    expect(enteredWithin('2026-11-20', '2026-11-20T14:00:00Z', 3)).toBe(true);
    expect(enteredWithin('2026-11-20', '2026-11-24T04:59:00Z', 3)).toBe(true); // 23:59 on the 23rd
  });

  it('refuses an entry made on the fourth day after', () => {
    expect(enteredWithin('2026-11-20', '2026-11-24T05:00:00Z', 3)).toBe(false); // 00:00 on the 24th
  });

  it('refuses an entry for a future day (made before the day began)', () => {
    expect(enteredWithin('2026-11-20', '2026-11-19T15:00:00Z', 3)).toBe(false);
  });
});
