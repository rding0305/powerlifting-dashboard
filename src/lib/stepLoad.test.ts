import { describe, expect, it } from 'vitest';
import { prescriptionSchema, type LoggedSet } from './schemas.js';
import { heaviestWorking, stepText } from './stepLoad.js';
import { prescriptionText } from './today.js';

const set = (value: number, over: Partial<LoggedSet> = {}): LoggedSet => ({
  load: { value, unit: 'lb' },
  reps: 10,
  tag: 'working',
  made: true,
  ...over,
});

describe('a load planned as steps from last time', () => {
  it('reads as steps up or down, or last time’s weight', () => {
    expect(stepText(1)).toBe('1 step up');
    expect(stepText(2)).toBe('2 steps up');
    expect(stepText(-1)).toBe('1 step down');
    expect(stepText(0)).toBe('last time’s weight');
  });

  it('is a valid planned load, in whole steps only', () => {
    const line = {
      id: 'rx1',
      exerciseId: 'pulldown',
      sets: 2,
      reps: { kind: 'range', min: 8, max: 12 },
      load: { kind: 'step', steps: 1 },
    };
    const parsed = prescriptionSchema.parse(line);
    expect(prescriptionText(parsed)).toBe('2 × 8–12 @ 1 step up');
    expect(
      prescriptionSchema.safeParse({ ...line, load: { kind: 'step', steps: 0.5 } }).success,
    ).toBe(false);
  });

  it('counts from the heaviest working set, not a warm-up or a set without a load', () => {
    expect(
      heaviestWorking([
        set(120, { tag: 'warm-up' }),
        set(90),
        set(105),
        { reps: 10, tag: 'working', made: true, load: null },
      ]),
    ).toEqual({ value: 105, unit: 'lb' });
    expect(heaviestWorking([set(120, { tag: 'last-warm-up' })])).toBeNull();
    // A kg stack is compared by weight, and keeps the unit it was entered in.
    expect(heaviestWorking([set(100), set(50, { load: { value: 50, unit: 'kg' } })])).toEqual({
      value: 50,
      unit: 'kg',
    });
  });
});
