import { describe, expect, it } from 'vitest';
import {
  backOffWeight,
  lastSingle,
  roundLoad,
  suggestSingle,
  targetRpe,
  usualShare,
} from './singleLoad.js';
import { plannedLoadSchema } from './schemas.js';
import { usualLine } from './speedGuide.js';
import { toKg } from './units.js';

const lb = (value: number) => ({ value, unit: 'lb' as const });

describe('back-offs from the single', () => {
  it('takes the share of the single and rounds to 2.5 or 5, halfway going down', () => {
    // 85% of 225 is 191.25: 190 either way.
    expect(backOffWeight(lb(225), { kind: 'ofSingle', percent: 85, roundTo: 5 })).toEqual(lb(190));
    expect(backOffWeight(lb(225), { kind: 'ofSingle', percent: 85, roundTo: 2.5 })).toEqual(
      lb(190),
    );
    expect(backOffWeight(lb(230), { kind: 'ofSingle', percent: 84, roundTo: 2.5 })).toEqual(
      lb(192.5),
    );
    expect(
      backOffWeight({ value: 102.5, unit: 'kg' }, { kind: 'ofSingle', percent: 82, roundTo: 2.5 }),
    ).toEqual({ value: 85, unit: 'kg' });
    expect(roundLoad(192.5, 5)).toBe(190);
    expect(roundLoad(192.6, 5)).toBe(195);
  });

  it('knows the coach’s shares after an RPE 7 or 8 single, and nothing off the table', () => {
    expect(usualShare(8, 4)).toBe(82);
    expect(usualShare(7, 4)).toBe(85);
    expect(usualShare(8, 8)).toBeNull();
    expect(usualShare(9, 4)).toBeNull();
  });

  it('counts the last single made, never a warm-up or a miss', () => {
    const set = (value: number, over = {}) => ({
      load: lb(value),
      reps: 1,
      tag: 'top' as const,
      made: true,
      ...over,
    });
    expect(lastSingle([set(210, { tag: 'last-warm-up' })])).toBeNull();
    expect(
      lastSingle([set(210, { tag: 'last-warm-up' }), set(225), set(235, { made: false, reps: 0 })]),
    ).toEqual(lb(225));
    expect(lastSingle([set(225), set(200, { reps: 4 })])).toEqual(lb(225));
  });

  it('accepts only a sensible share and the two roundings', () => {
    const ok = (percent: number, roundTo: number) =>
      plannedLoadSchema.safeParse({ kind: 'ofSingle', percent, roundTo }).success;
    expect(ok(85, 2.5)).toBe(true);
    expect(ok(85, 5)).toBe(true);
    expect(ok(85, 10)).toBe(false);
    expect(ok(270, 5)).toBe(false);
    expect(ok(20, 5)).toBe(false);
  });
});

describe('suggestSingle', () => {
  // Speed falling 0.008 per lb: 210 usually takes 1 / 1.1 s, 230 takes 1 / 0.94 s.
  const line = usualLine(
    [190, 200, 210, 220, 230].map((x) => ({
      date: '2026-12-01',
      kg: toKg(lb(x)),
      repTime: 1 / (1.1 - 0.008 * (x - 210)),
    })),
  );
  const rated = [6, 7, 8, 9].map((rpe) => ({ rpe, repTime: 1 / (1.2 - 0.15 * (rpe - 6)) }));

  it('goes by the RPE chart alone without a rep time or enough history', () => {
    // 210 × 92.2 / 89.2 = 217.1
    const byRpe = { weight: lb(217.5), seconds: null, speed: null };
    expect(suggestSingle({ weight: lb(210), rpe: 7, repTime: null }, 8, line, rated)).toEqual(
      byRpe,
    );
    expect(suggestSingle({ weight: lb(210), rpe: 7, repTime: 0.9 }, 8, null, [])).toEqual(byRpe);
  });

  it('lets speed move it, but never by more than 5 lb either way', () => {
    // Very fast, then very slow: far past 5 lb if speed had its way.
    const fast = suggestSingle({ weight: lb(210), rpe: 7, repTime: 0.7 }, 8, line, rated);
    const slow = suggestSingle({ weight: lb(210), rpe: 7, repTime: 1.6 }, 8, line, rated);
    expect(fast).toMatchObject({ weight: lb(222.5), speed: 'up' });
    expect(slow).toMatchObject({ weight: lb(212.5), speed: 'down' });
    // Heavier than the warm-up, so slower than it.
    expect(fast?.seconds).toBeGreaterThan(0.7);
  });

  it('stays in the warm-up’s unit', () => {
    expect(
      suggestSingle({ weight: { value: 100, unit: 'kg' }, rpe: 7, repTime: null }, 8, null, []),
    ).toMatchObject({ weight: { value: 102.5, unit: 'kg' } });
  });

  it('suggests nothing from an RPE under 6', () => {
    expect(suggestSingle({ weight: lb(210), rpe: 5.5, repTime: 0.9 }, 8, line, rated)).toBeNull();
  });

  it('aims for the middle of a planned RPE range', () => {
    expect(targetRpe({ rpe: { min: 8, max: 8 } })).toBe(8);
    expect(targetRpe({ rpe: { min: 7, max: 8 } })).toBe(7.5);
    expect(targetRpe({})).toBeNull();
  });
});
