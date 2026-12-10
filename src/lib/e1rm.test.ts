import { describe, expect, it } from 'vitest';
import { bestE1rm, chartPercent, setE1rm } from './e1rm.js';
import type { LoggedSet } from './schemas.js';

const set = (over: Partial<LoggedSet>): LoggedSet => ({
  load: { value: 100, unit: 'kg' },
  reps: 1,
  tag: 'working',
  made: true,
  ...over,
});

describe('chartPercent', () => {
  it('reads a single at RPE 10 as 100% and shifts one cell per half RPE', () => {
    expect(chartPercent(1, 10)).toBe(100);
    expect(chartPercent(1, 9)).toBe(95.5);
    expect(chartPercent(2, 10)).toBe(95.5); // same reps-to-failure as a single at 9
    expect(chartPercent(3, 8)).toBe(86.3);
  });

  it('falls with every extra rep in reserve', () => {
    let previous = 101;
    for (let n = 1; n <= 13; n += 0.5) {
      const pct = chartPercent(1, 10 - (n - 1));
      expect(pct).not.toBeNull();
      expect(pct ?? 0).toBeLessThan(previous);
      previous = pct ?? 0;
    }
  });

  it('has no value beyond 13 reps to failure or above RPE 10', () => {
    expect(chartPercent(8, 4)).toBeNull(); // 14 to failure
    expect(chartPercent(1, 10.5)).toBeNull();
  });
});

describe('setE1rm', () => {
  it('treats a made single at RPE 9.5+ or a made attempt as a tested max', () => {
    expect(setE1rm(set({ rpe: 9.5 }))).toEqual({ kg: 100, source: 'tested' });
    expect(setE1rm(set({ tag: 'attempt' }))).toEqual({ kg: 100, source: 'tested' });
  });

  it('uses the RPE chart when RPE is logged', () => {
    const e = setE1rm(set({ reps: 3, rpe: 8 }));
    expect(e?.source).toBe('rpe');
    expect(e?.kg).toBeCloseTo(100 / 0.863, 6);
  });

  it('converts lb loads to kg first', () => {
    const e = setE1rm(set({ load: { value: 225, unit: 'lb' }, rpe: 10 }));
    expect(e?.kg).toBeCloseTo(102.058, 3);
  });

  it('uses Epley only for an AMRAP or RPE 10 set of at most 10 reps', () => {
    expect(setE1rm(set({ reps: 5 }), true)).toEqual({ kg: 100 * (1 + 5 / 30), source: 'amrap' });
    expect(setE1rm(set({ reps: 12 }), true)).toBeNull();
  });

  it('gives no estimate from a set logged below RPE 6 (the coach does not trust those)', () => {
    expect(setE1rm(set({ reps: 4, rpe: 1 }))).toBeNull();
    expect(setE1rm(set({ reps: 2, rpe: 5.5 }))).toBeNull();
    expect(setE1rm(set({ reps: 5, rpe: 5.5 }), true)).toBeNull();
    expect(setE1rm(set({ reps: 2, rpe: 6 }))?.source).toBe('rpe');
    // A made attempt is a lift that happened, whatever RPE was written next to it.
    expect(setE1rm(set({ tag: 'attempt', rpe: 5 }))).toEqual({ kg: 100, source: 'tested' });
  });

  it('gives no estimate for a submaximal set without RPE (this program trains far from failure)', () => {
    expect(setE1rm(set({ reps: 2 }))).toBeNull();
  });

  it('reads the reps done before a miss as RPE 10, never as a tested max', () => {
    // 100 kg × 5 then a failed 6th: 5 reps to failure, 86.3% on the chart.
    expect(setE1rm(set({ made: false, reps: 5, rpe: 7 }))).toEqual({
      kg: 10000 / 86.3,
      source: 'rpe',
    });
    // A missed double with the first rep done is a single at RPE 10, not a tested max.
    expect(setE1rm(set({ made: false, reps: 1, tag: 'attempt' }))).toEqual({
      kg: 100,
      source: 'rpe',
    });
  });

  it('gives no estimate for a miss with no rep done, warm-ups, or bodyweight-only sets', () => {
    expect(setE1rm(set({ made: false, reps: 0, rpe: 10 }))).toBeNull();
    expect(setE1rm(set({ tag: 'last-warm-up', rpe: 9.5 }))).toBeNull();
    expect(setE1rm(set({ load: null, rpe: 9 }))).toBeNull();
  });
});

describe('bestE1rm', () => {
  it('takes the highest estimate and prefers a tested max on a tie', () => {
    expect(bestE1rm([null, { kg: 100, source: 'rpe' }, { kg: 110, source: 'amrap' }])?.kg).toBe(
      110,
    );
    expect(
      bestE1rm([
        { kg: 100, source: 'rpe' },
        { kg: 100, source: 'tested' },
      ])?.source,
    ).toBe('tested');
    expect(bestE1rm([null])).toBeNull();
  });
});
