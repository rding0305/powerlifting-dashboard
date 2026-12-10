import { describe, expect, it } from 'vitest';
import type { Block, Session } from './schemas.js';
import {
  lastLogged,
  lastTime,
  loggedFor,
  nextPlanned,
  plannedOn,
  prescriptionText,
  setLines,
  setsText,
  weekStrip,
} from './today.js';

const lb = (value: number) => ({ value, unit: 'lb' as const });
const block = (status: Block['status'], dates: string[]): Block => ({
  athleteId: 'a',
  name: 'B',
  type: 'strength',
  startDate: dates[0] ?? '2026-11-23',
  weeks: 1,
  daysPerWeek: dates.length,
  status,
  days: dates.map((date, i) => ({ week: 1, day: i + 1, date, items: [] })),
});

const blocks = [
  { id: 'old', data: block('done', ['2026-11-26']) },
  { id: 'draft', data: block('draft', ['2026-11-26', '2026-12-01']) },
  { id: 'cur', data: block('active', ['2026-11-26', '2026-11-28']) },
];

describe('planned days', () => {
  it('finds the day on a date, preferring the active block and never a finished one', () => {
    expect(plannedOn(blocks, 'a', '2026-11-26')?.blockId).toBe('cur');
    expect(plannedOn(blocks, 'b', '2026-11-26')).toBeNull();
  });

  it('finds the next planned day after a date', () => {
    expect(nextPlanned(blocks, 'a', '2026-11-26')?.day.date).toBe('2026-11-28');
  });

  it('finds the session logged against a planned day', () => {
    const ref = plannedOn(blocks, 'a', '2026-11-26');
    if (!ref) throw new Error('setup');
    const s = { id: 's1', data: { planned: { blockId: 'cur', week: 1, day: 1 } } as Session };
    expect(loggedFor([s], ref)?.id).toBe('s1');
  });
});

describe('looking back', () => {
  it('finds a past day in a finished block when asked to', () => {
    const past = [{ id: 'old', data: block('done', ['2026-10-05']) }];
    expect(plannedOn(past, 'a', '2026-10-05')).toBeNull();
    expect(plannedOn(past, 'a', '2026-10-05', { includeDone: true })?.blockId).toBe('old');
    // An open block still wins over a finished one on the same date.
    expect(plannedOn(blocks, 'a', '2026-11-26', { includeDone: true })?.blockId).toBe('cur');
  });

  it('marks each day of the week done, missed, planned or rest', () => {
    const logged = {
      id: 's1',
      data: { athleteId: 'a', date: '2026-11-23', entries: [] } as unknown as Session,
    };
    const week = [
      { id: 'w', data: block('active', ['2026-11-23', '2026-11-25', '2026-11-27', '2026-11-29']) },
    ];
    // Wednesday's planned day was logged a day late, on Thursday.
    const late = {
      id: 's2',
      data: {
        athleteId: 'a',
        date: '2026-11-26',
        planned: { blockId: 'w', week: 1, day: 2 },
        entries: [],
      } as unknown as Session,
    };
    expect(
      weekStrip(week, [logged, late], 'a', '2026-11-27', '2026-11-26').map((d) => d.status),
    ).toEqual(['done', 'rest', 'done', 'done', 'planned', 'rest', 'planned']);
    expect(weekStrip(week, [logged], 'a', '2026-11-27', '2026-11-26')).toEqual([
      { date: '2026-11-23', status: 'done' },
      { date: '2026-11-24', status: 'rest' },
      { date: '2026-11-25', status: 'missed' },
      { date: '2026-11-26', status: 'rest' },
      { date: '2026-11-27', status: 'planned' },
      { date: '2026-11-28', status: 'rest' },
      { date: '2026-11-29', status: 'planned' },
    ]);
  });

  it('shows a skipped day as skipped, past or future, unless it was logged after all', () => {
    const b = block('active', ['2026-11-23', '2026-11-25', '2026-11-27']);
    const skip = { reason: 'sick' as const };
    const days = b.days.map((d) => (d.day === 1 ? d : { ...d, skipped: skip }));
    const week = [{ id: 'w', data: { ...b, days } }];
    const doneAnyway = {
      id: 's',
      data: {
        athleteId: 'a',
        date: '2026-11-28',
        planned: { blockId: 'w', week: 1, day: 3 },
        entries: [],
      } as unknown as Session,
    };
    expect(
      weekStrip(week, [], 'a', '2026-11-25', '2026-11-26')
        .slice(0, 5)
        .map((d) => d.status),
    ).toEqual(['missed', 'rest', 'skipped', 'rest', 'skipped']);
    expect(weekStrip(week, [doneAnyway], 'a', '2026-11-25', '2026-11-26')[4]?.status).toBe('done');
  });
});

describe('text', () => {
  it('describes a prescription in the athlete unit', () => {
    expect(
      prescriptionText({
        id: 'p',
        exerciseId: 'e',
        sets: 3,
        reps: { kind: 'fixed', n: 4 },
        load: { kind: 'weight', weight: lb(272.5) },
        rpe: { min: 6, max: 7 },
        tag: 'working',
      }),
    ).toBe('3 × 4 @ 272.5 lb · RPE 6–7');
  });

  it('keeps a load in the unit it was planned in (a kg machine stays in kg)', () => {
    expect(
      prescriptionText({
        id: 'p',
        exerciseId: 'e',
        sets: 2,
        reps: { kind: 'fixed', n: 12 },
        load: { kind: 'weight', weight: { value: 64, unit: 'kg' } },
        tag: 'working',
      }),
    ).toBe('2 × 12 @ 64 kg');
  });

  it('shows each logged set in the unit it was entered in', () => {
    expect(
      setsText(
        [
          { load: lb(415), reps: 1, tag: 'top', made: true },
          { load: { value: 64, unit: 'kg' }, reps: 12, tag: 'working', made: true },
          { load: { value: 64, unit: 'kg' }, reps: 12, tag: 'working', made: true },
          { load: lb(64), reps: 12, tag: 'working', made: true },
        ],
        'lb',
      ),
    ).toBe('1 × 1 @ 415; 2 × 12 @ 64 kg; 1 × 12 @ 64');
  });

  it('lists each set’s reps when sets have their own', () => {
    expect(
      prescriptionText({
        id: 'p',
        exerciseId: 'e',
        sets: 2,
        reps: { kind: 'perSet', each: [9, 8] },
        load: { kind: 'weight', weight: lb(60) },
        tag: 'working',
      }),
    ).toBe('9, 8 @ 60 lb');
  });

  it('lists each set’s weight when sets have their own', () => {
    expect(
      prescriptionText({
        id: 'p',
        exerciseId: 'e',
        sets: 3,
        reps: { kind: 'fixed', n: 1 },
        load: { kind: 'perSet', unit: 'lb', each: [410, 430, 450] },
        tag: 'top',
      }),
    ).toBe('3 × 1 @ 410, 430, 450 lb');
  });

  it('reads logged sets like the plan, sets × reps @ load, each group with its rep times', () => {
    expect(
      setsText(
        [
          { load: lb(300), reps: 1, tag: 'top', made: true, repTime: 1.2 },
          { load: lb(267.5), reps: 4, tag: 'back-off', made: true },
          { load: lb(267.5), reps: 4, tag: 'back-off', made: true, repTime: 1.17 },
        ],
        'lb',
      ),
    ).toBe('1 × 1 @ 300 · 1.2s; 2 × 4 @ 267.5 · 1.17s');
    expect(setsText([{ load: lb(245), reps: 2, tag: 'working', made: true }], 'lb')).toBe(
      '1 × 2 @ 245',
    );
    expect(setsText([{ load: null, reps: 8, tag: 'working', made: true }], 'lb')).toBe(
      '1 × 8 @ BW',
    );
  });

  it('says which sets were missed, so a failed attempt never reads as lifted', () => {
    expect(
      setsText(
        [
          { load: lb(235), reps: 1, tag: 'working', made: true, repTime: 1.548 },
          { load: lb(245), reps: 0, tag: 'top', made: false },
          { load: lb(205), reps: 2, tag: 'back-off', made: true },
          { load: lb(205), reps: 1, tag: 'back-off', made: false },
        ],
        'lb',
      ),
    ).toBe('1 × 1 @ 235 · 1.548s; 1 missed @ 245; 1 × 2 @ 205; 1 × 1 @ 205 + a missed rep');
  });

  it('shows RPE: one number when every set in a group had it, else each set’s', () => {
    const set = (rpe?: number, repTime?: number) => ({
      load: lb(145),
      reps: 4,
      tag: 'working' as const,
      made: true,
      ...(rpe === undefined ? {} : { rpe }),
      ...(repTime === undefined ? {} : { repTime }),
    });
    expect(setsText([set(8), set(8), set(8)], 'lb')).toBe('3 × 4 @ 145 · RPE 8');
    expect(setsText([set(7), set(7.5), set(8)], 'lb')).toBe('3 × 4 @ 145 · RPE 7, 7.5, 8');
    expect(setsText([set(7), set(), set(8)], 'lb')).toBe('3 × 4 @ 145 · RPE 7, –, 8');
    expect(setsText([set(), set()], 'lb')).toBe('2 × 4 @ 145');
    expect(setsText([set(7, 1.1)], 'lb')).toBe('1 × 4 @ 145 · RPE 7 · 1.1s');
    expect(setLines([set(7), { ...set(9), load: lb(165), reps: 1 }], 'lb')).toEqual([
      '1 × 4 @ 145 · RPE 7',
      '1 × 1 @ 165 · RPE 9',
    ]);
  });
});

describe('lastTime', () => {
  const s = (date: string, load: number, athleteId = 'a'): { id: string; data: Session } => ({
    id: date,
    data: {
      athleteId,
      date,
      type: 'normal',
      createdAt: `${date}T12:00:00Z`,
      entries: [
        {
          exerciseId: 'sq',
          sets: [
            { load: lb(135), reps: 5, tag: 'warm-up', made: true },
            { load: lb(load), reps: 4, tag: 'working', made: true },
          ],
        },
      ],
    },
  });

  it('returns the most recent earlier working sets for that athlete and exercise', () => {
    const r = lastTime(
      [s('2026-11-11', 250), s('2026-11-18', 260), s('2026-11-25', 270, 'b')],
      'a',
      'sq',
      '2026-11-25',
    );
    expect(r?.date).toBe('2026-11-18');
    expect(r?.sets).toHaveLength(1);
  });

  it('is null when there is nothing before the date', () => {
    expect(lastTime([s('2026-11-25', 270)], 'a', 'sq', '2026-11-25')).toBeNull();
  });
});

describe('next planned day', () => {
  it('never names a skipped day as next', () => {
    const b = block('active', ['2026-11-30', '2026-12-02', '2026-12-04']);
    const days = b.days.map((d) =>
      d.day === 1 ? { ...d, skipped: { reason: 'travel' as const } } : d,
    );
    expect(nextPlanned([{ id: 'n', data: { ...b, days } }], 'a', '2026-11-28')?.day.date).toBe(
      '2026-12-02',
    );
  });
});

describe('lastLogged (planning)', () => {
  const s = (
    date: string,
    reps: number,
    planned?: { blockId: string; week: number; day: number },
  ): { id: string; data: Session } => ({
    id: `${date}-${String(reps)}`,
    data: {
      athleteId: 'a',
      date,
      type: 'normal',
      createdAt: `${date}T12:00:00Z`,
      ...(planned ? { planned } : {}),
      entries: [
        {
          exerciseId: 'push',
          sets: [
            { load: lb(20), reps: 15, tag: 'warm-up', made: true },
            { load: lb(30), reps, tag: 'working', made: true },
          ],
        },
      ],
    },
  });
  const b = { id: 'b1', athleteId: 'a', startDate: '2026-11-09' };
  const sessions = [
    s('2026-11-02', 10),
    s('2026-11-12', 11, { blockId: 'b1', week: 1, day: 3 }),
    s('2026-11-19', 12, { blockId: 'b1', week: 2, day: 3 }),
  ];

  it('gives the latest earlier week of this block, working sets only', () => {
    const r = lastLogged(sessions, b, 'push', { week: 3 });
    expect(r).toMatchObject({ week: 2, date: '2026-11-19' });
    expect(r?.sets.map((x) => x.reps)).toEqual([12]);
    expect(lastLogged(sessions, b, 'push', { week: 2 })?.week).toBe(1);
  });

  it('falls back to before the block for its first week, and to nothing', () => {
    expect(lastLogged(sessions, b, 'push', { week: 1 })).toMatchObject({
      week: null,
      date: '2026-11-02',
    });
    expect(lastLogged(sessions, b, 'squat', { week: 3 })).toBeNull();
  });

  it('prefers the same day number, so a day planned twice a week reads its own sets', () => {
    const withDay1 = [...sessions, s('2026-11-16', 8, { blockId: 'b1', week: 2, day: 1 })];
    // Week 2 day 3 is later, but day 1 is planned from day 1.
    expect(lastLogged(withDay1, b, 'push', { week: 3, day: 1 })).toMatchObject({
      week: 2,
      day: 1,
      sets: [{ reps: 8 }],
    });
    // No day 2 logged: the latest of any day.
    expect(lastLogged(withDay1, b, 'push', { week: 3, day: 2 })).toMatchObject({
      week: 2,
      day: 3,
    });
  });
});
