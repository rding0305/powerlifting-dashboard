import { describe, expect, it } from 'vitest';
import type { Session } from './schemas.js';
import {
  expectedTime,
  pastSingles,
  ratedTimes,
  rpeFromTime,
  usualLine,
  type Single,
} from './speedGuide.js';

/** Singles on a line: speed (1 / rep time) falls 0.0165 per kg from 0.9 at 130 kg. */
const speedAt = (kg: number) => 0.9 - 0.0165 * (kg - 130);
const onLine = (kg: number, date: string, off = 0): Single => ({
  date,
  kg,
  repTime: 1 / (speedAt(kg) + off),
});

describe('the usual rep time at a load', () => {
  const singles = [
    onLine(130, '2026-11-01', 0.01),
    onLine(135, '2026-11-08', -0.01),
    onLine(140, '2026-11-15', 0.01),
    onLine(142.5, '2026-11-22', -0.01),
    onLine(137.5, '2026-11-29'),
  ];

  it('needs four singles at two loads, and a line that slows as the load goes up', () => {
    expect(usualLine(singles.slice(0, 3))).toBeNull();
    expect(usualLine(singles.map((s) => ({ ...s, kg: 130 })))).toBeNull();
    // Faster when heavier isn't a load-speed line.
    expect(
      usualLine(singles.map((s) => ({ ...s, repTime: 1 / (0.5 + 0.01 * (s.kg - 130)) }))),
    ).toBe(null);
    expect(usualLine(singles)).not.toBeNull();
  });

  it('gives the usual time with a band, in seconds to two places', () => {
    const line = usualLine(singles);
    if (!line) throw new Error('no line');
    const e = expectedTime(line, 140, []);
    expect(e?.usual).toBeCloseTo(1 / speedAt(140), 1);
    expect(e?.today).toBeNull();
    expect(e && e.low < e.usual && e.usual < e.high).toBe(true);
    expect(String(e?.usual)).toMatch(/^\d\.\d{1,2}$/);
  });

  it("moves the prediction by how today's earlier singles ran against the line", () => {
    const line = usualLine(singles);
    if (!line) throw new Error('no line');
    // Today's 135 was slower than usual by 0.04 in speed: the 142.5 is expected slower too.
    const slow = expectedTime(line, 142.5, [{ kg: 135, repTime: 1 / (speedAt(135) - 0.04) }]);
    expect(slow?.today).toBeCloseTo(1 / (speedAt(142.5) - 0.04), 1);
    expect(slow && slow.today !== null && slow.today > slow.usual).toBe(true);
    const fast = expectedTime(line, 142.5, [{ kg: 135, repTime: 1 / (speedAt(135) + 0.04) }]);
    expect(fast && fast.today !== null && fast.today < fast.usual).toBe(true);
  });

  it('says nothing far outside the loads it was drawn through', () => {
    const line = usualLine(singles);
    if (!line) throw new Error('no line');
    expect(expectedTime(line, 142.5 * 1.05, [])).not.toBeNull();
    expect(expectedTime(line, 160, [])).toBeNull();
    expect(expectedTime(line, 100, [])).toBeNull();
  });
});

describe('the RPE a rep time has usually been given', () => {
  /** Rated sets where a slower rep was rated harder: 1.0 s → 6 up to 1.9 s → 10. */
  const rated = Array.from({ length: 18 }, (_, i) => {
    const rpe = 6 + (i % 9) * 0.5;
    return { repTime: 1 + (rpe - 6) * 0.225 + (i < 9 ? 0.01 : -0.01), rpe };
  });

  it('reads the rating off the athlete’s own sets, to the half point, with a band', () => {
    expect(rpeFromTime(rated, 1.45)).toEqual({ rpe: 8, low: 7.5, high: 8.5 });
    // Slower or faster than anything rated: the hardest or easiest rating seen.
    expect(rpeFromTime(rated, 3)?.rpe).toBe(10);
    expect(rpeFromTime(rated, 0.5)?.rpe).toBe(6);
  });

  it('never goes past RPE 10 in the band', () => {
    expect(rpeFromTime(rated, 3)?.high).toBe(10);
  });

  it('stays quiet with under 15 rated sets, or ratings all alike', () => {
    expect(rpeFromTime(rated.slice(0, 14), 1.45)).toBeNull();
    expect(
      rpeFromTime(
        rated.map((r) => ({ ...r, rpe: 7 })),
        1.45,
      ),
    ).toBeNull();
  });

  it('stays quiet when rep time has not tracked the ratings', () => {
    // The same times with the ratings shuffled against them.
    const noisy = rated.map((r, i) => ({ repTime: r.repTime, rpe: 6 + ((i * 5) % 9) * 0.5 }));
    expect(rpeFromTime(noisy, 1.45)).toBeNull();
  });
});

describe('reading singles and rated sets from sessions', () => {
  const lb = (value: number) => ({ value, unit: 'lb' as const });
  const set = (over: object) => ({ load: lb(300), reps: 1, tag: 'top', made: true, ...over });
  const session = (date: string, sets: object[], over: object = {}) =>
    ({
      athleteId: 'a1',
      date,
      type: 'normal',
      entries: [{ exerciseId: 'sq', sets }],
      createdAt: `${date}T12:00:00Z`,
      ...over,
    }) as unknown as Session;

  const sessions = [
    session('2026-08-01', [set({ repTime: 1.1 })]),
    session('2026-11-20', [
      set({ repTime: 1.2, rpe: 7 }),
      set({ repTime: 2.4, rpe: 10 }),
      set({ repTime: 1.5, made: false, reps: 0 }),
      set({ reps: 3, repTime: 1.3, rpe: 7.5, load: lb(270) }),
      set({ repTime: 1.0, tag: 'warm-up', rpe: 5, load: lb(250) }),
      set({}),
    ]),
    session('2026-11-27', [set({ repTime: 1.25 })], { gear: { sleeves: 'stiff' } }),
    session('2026-11-28', [set({ repTime: 1.3 })], { athleteId: 'a2' }),
    session('2026-12-09', [set({ repTime: 1.4 })]),
  ];

  it('takes made, timed singles of the last 12 weeks before the day, short of a max', () => {
    const got = pastSingles(sessions, 'a1', 'sq', '2026-12-09', false);
    expect(got.map((s) => [s.date, s.repTime])).toEqual([
      ['2026-11-20', 1.2],
      ['2026-11-20', 1.0],
    ]);
    expect(got[0]?.kg).toBeCloseTo(136.08, 1);
    // In stiff sleeves, only the stiff-sleeve singles.
    expect(pastSingles(sessions, 'a1', 'sq', '2026-12-09', true).map((s) => s.date)).toEqual([
      '2026-11-27',
    ]);
    // Not a squat: sleeves don't split the singles.
    expect(pastSingles(sessions, 'a1', 'sq', '2026-12-09', null)).toHaveLength(3);
  });

  it('takes rated, timed sets; for a first-rep timer only singles', () => {
    expect(ratedTimes(sessions, 'a1', 'sq', '2026-12-09', 'last')).toEqual([
      { repTime: 1.2, rpe: 7 },
      { repTime: 2.4, rpe: 10 },
      { repTime: 1.3, rpe: 7.5 },
      { repTime: 1.0, rpe: 5 },
    ]);
    expect(ratedTimes(sessions, 'a1', 'sq', '2026-12-09', 'first')).toEqual([
      { repTime: 1.2, rpe: 7 },
      { repTime: 2.4, rpe: 10 },
      { repTime: 1.0, rpe: 5 },
    ]);
  });
});
