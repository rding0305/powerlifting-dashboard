import { describe, expect, it } from 'vitest';
import {
  backOffWeight,
  earlierSingle,
  lastSingle,
  roundLoad,
  suggestSingle,
  targetRpe,
  usualShare,
} from './singleLoad.js';
import { plannedLoadSchema, type LoggedSet, type Prescription, type Session } from './schemas.js';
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

describe('earlierSingle', () => {
  const single = (over: Partial<LoggedSet> = {}): LoggedSet => ({
    load: lb(225),
    reps: 1,
    tag: 'top',
    made: true,
    ...over,
  });
  const session = (date: string, sets: LoggedSet[], athleteId = 'a', exerciseId = 'bp') =>
    ({ athleteId, date, type: 'training', entries: [{ exerciseId, sets }] }) as unknown as Session;
  const line: Prescription = {
    id: 'sixes',
    exerciseId: 'bp',
    sets: 3,
    reps: { kind: 'fixed', n: 6 },
    load: { kind: 'ofSingle', percent: 82, roundTo: 5 },
    tag: 'working',
  };
  const wednesday = { athleteId: 'a', date: '2027-01-13' };
  const from = (sessions: Session[], items: Prescription[] = [line]) =>
    earlierSingle('sixes', items, sessions, wednesday);

  it('is the newest single of the exercise in the 7 days before, with its date', () => {
    const friday = session('2027-01-08', [single({ load: lb(230) })]);
    const monday = session('2027-01-11', [single()]);
    expect(from([monday, friday])).toEqual({ ...lb(225), date: '2027-01-11' });
    expect(from([friday])).toEqual({ ...lb(230), date: '2027-01-08' });
    expect(from([session('2027-01-06', [single()])])).toMatchObject({ date: '2027-01-06' });
  });

  it('leaves out older, same-day and later ones, other exercises, athletes and warm-ups', () => {
    expect(
      from([
        session('2027-01-05', [single()]),
        session('2027-01-13', [single()]),
        session('2027-01-15', [single()]),
        session('2027-01-11', [single()], 'b'),
        session('2027-01-11', [single()], 'a', 'tempo'),
        session('2027-01-11', [single({ tag: 'last-warm-up' }), single({ reps: 4 })]),
      ]),
    ).toBeNull();
  });

  it('does not reach past a newer single that was missed', () => {
    const friday = session('2027-01-08', [single()]);
    const missed = single({ reps: 0, made: false });
    expect(from([friday, session('2027-01-11', [missed])])).toBe('missed-earlier');
    // A made single before the miss still counts.
    expect(from([friday, session('2027-01-11', [single(), missed])])).toMatchObject(lb(225));
  });

  it('is for days planned without their own single only', () => {
    const top: Prescription = {
      id: 'top',
      exerciseId: 'bp',
      sets: 1,
      reps: { kind: 'fixed', n: 1 },
      load: { kind: 'open' },
      tag: 'top',
    };
    const monday = [session('2027-01-11', [single()])];
    expect(from(monday, [top, line])).toBeNull();
    // A last warm-up, another exercise's single or one planned after it isn't its own.
    expect(from(monday, [{ ...top, tag: 'last-warm-up' }, line])).not.toBeNull();
    expect(from(monday, [{ ...top, exerciseId: 'sq' }, line, top])).not.toBeNull();
    expect(earlierSingle('gone', [line], monday, wednesday)).toBeNull();
  });
});
