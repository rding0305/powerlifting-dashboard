import { describe, expect, it } from 'vitest';
import {
  blockCards,
  bodyweightTrend,
  coverage,
  estimateCheck,
  liftHistory,
  repeatSets,
  relativeStrength,
  slowdowns,
  speedPoints,
  speedTrend,
  timedSets,
  type SpeedPoint,
  weeklyMuscles,
} from './insights.js';
import type { DayLog, Exercise, LoggedSet, Session } from './schemas.js';

const lb = (value: number) => ({ value, unit: 'lb' as const });
const squat: Exercise = {
  name: 'Squat',
  aliases: [],
  role: 'competition',
  lift: 'squat',
  primary: ['quads'],
  secondary: [],
  loadType: 'barbell',
  defaultUnit: 'lb',
};
const row: Exercise = { ...squat, name: 'Row', role: 'accessory', primary: ['lats'] };
delete (row as Partial<Exercise>).lift;
const exercises = new Map([
  ['sq', squat],
  ['row', row],
]);

const s = (load: number, reps: number, extra: Partial<LoggedSet> = {}): LoggedSet => ({
  load: lb(load),
  reps,
  tag: 'working',
  made: true,
  ...extra,
});
const session = (
  date: string,
  sets: LoggedSet[],
  over: Partial<Session> = {},
  accessory: LoggedSet[] = [],
): Session => ({
  athleteId: 'a',
  date,
  type: 'normal',
  entries: [
    { exerciseId: 'sq', sets },
    ...(accessory.length ? [{ exerciseId: 'row', sets: accessory }] : []),
  ],
  createdAt: `${date}T18:00:00.000Z`,
  ...over,
});

const sessions: Session[] = [
  // Gym max without stiff sleeves.
  session(
    '2026-05-01',
    [s(315, 1, { tag: 'attempt' }), s(330, 1, { tag: 'attempt', made: false })],
    {
      type: 'max-test',
    },
  ),
  // Stiff sleeves: an estimate, then the meet.
  session('2026-06-22', [s(320, 1, { rpe: 8, repTime: 1.22 }), s(280, 3, { rpe: 7 })], {
    gear: { sleeves: 'stiff' },
  }),
  session('2026-09-19', [s(350, 1, { tag: 'attempt' })], {
    type: 'meet',
    gear: { sleeves: 'stiff' },
  }),
  // After: no stiff sleeves, timed singles and back-offs.
  session(
    '2026-11-18',
    [
      s(290, 1, { rpe: 7, repTime: 1.173, tag: 'top' }),
      s(255, 3, { repTime: 1.197, tag: 'back-off' }),
      s(255, 3, { repTime: 1.115, tag: 'back-off' }),
      s(255, 3, { repTime: 1.174, tag: 'back-off' }),
    ],
    {},
    [s(110, 9), s(110, 9, { rpe: 9 })],
  ),
  session('2026-11-25', [s(290, 1, { repTime: 1.19, tag: 'working' })]),
];

describe('liftHistory', () => {
  it('lists tested singles with where and in what sleeves, and weekly estimates apart', () => {
    const h = liftHistory(sessions, exercises, 'squat', 'lb', new Set());
    expect(h.tests).toEqual([
      { date: '2026-05-01', value: 315, kind: 'gym', stiff: false },
      { date: '2026-09-19', value: 350, kind: 'meet', stiff: true },
    ]);
    expect(h.estimates.map((e) => [e.week, e.stiff])).toEqual([
      ['2026-06-22', true],
      ['2026-11-16', false],
    ]);
    // 320 × 1 @ 8 is 92.2% on the chart.
    expect(h.estimates[0]?.value).toBeCloseTo(347.1, 1);
  });

  it('checks the estimate going into each test against what was lifted', () => {
    const h = liftHistory(sessions, exercises, 'squat', 'lb', new Set());
    expect(estimateCheck(h, true)).toEqual([
      {
        date: '2026-09-19',
        tested: 350,
        estimate: 347.1,
        estimateWeek: '2026-06-22',
        diffPct: -0.8,
      },
    ]);
  });
});

describe('speed', () => {
  it('takes every timed made single, with its sleeves', () => {
    const p = speedPoints(sessions, exercises, 'squat', 'lb');
    expect(p).toEqual([
      { date: '2026-06-22', load: 320, reps: 1, repTime: 1.22, stiff: true, max: false },
      { date: '2026-11-18', load: 290, reps: 1, repTime: 1.173, stiff: false, max: false },
      { date: '2026-11-25', load: 290, reps: 1, repTime: 1.19, stiff: false, max: false },
    ]);
  });

  it('follows any weight × reps timed on two different days; sets on one day count once', () => {
    const t = timedSets(sessions, exercises, 'squat', 'lb');
    expect(t.filter((p) => p.reps === 3)).toHaveLength(3);
    // 255 × 3 was timed three times, but all on Nov 18: not a repeat.
    expect(repeatSets(t)).toEqual([{ load: 290, reps: 1, days: 2, last: '2026-11-25' }]);
    const later = session('2026-12-02', [s(255, 3, { repTime: 1.08, tag: 'back-off' })]);
    // The most recently timed first, so "Speed at" opens on current training.
    expect(repeatSets(timedSets([...sessions, later], exercises, 'squat', 'lb'))).toEqual([
      { load: 255, reps: 3, days: 2, last: '2026-12-02' },
      { load: 290, reps: 1, days: 2, last: '2026-11-25' },
    ]);
  });

  it('measures the slowdown from the first to the last timed back-off at one load', () => {
    expect(slowdowns(sessions, exercises, 'squat', 'lb')).toEqual([
      { date: '2026-11-18', load: 255, reps: 3, first: 1.197, last: 1.174, diff: -0.023 },
    ]);
  });
});

describe('coverage', () => {
  it('counts, per week, main-lift sets with RPE and rep time, and isolation sets with RPE', () => {
    const c = coverage(sessions, exercises, '2026-11-16', '2026-11-29');
    expect(c).toEqual([
      { week: '2026-11-16', main: 4, mainRpe: 1, mainTime: 4, iso: 2, isoRpe: 1 },
      { week: '2026-11-23', main: 1, mainRpe: 0, mainTime: 1, iso: 0, isoRpe: 0 },
    ]);
  });
});

describe('bodyweight', () => {
  const day = (date: string, value: number): DayLog => ({
    athleteId: 'a',
    date,
    bodyweight: lb(value),
    firstEntered: {},
  });
  const days = [
    day('2026-09-17', 222),
    day('2026-09-18', 223),
    day('2026-09-20', 224),
    ...Array.from({ length: 28 }, (_, i) =>
      day(`2026-10-${String(i + 1).padStart(2, '0')}`, 220 - i * 0.1),
    ),
  ];

  it('gives the 7-day average and the weekly rate over the last 4 weeks', () => {
    const t = bodyweightTrend(days, 'lb');
    expect(t.points).toHaveLength(31);
    const last = t.avg7.at(-1);
    expect(last?.date).toBe('2026-10-28');
    expect(last?.value).toBeCloseTo(217.6, 1);
    expect(t.ratePerWeek).toBeCloseTo(-0.7, 1);
  });

  it('puts each test next to the bodyweight that day or within 3 days', () => {
    const tests = [
      { date: '2026-09-19', value: 350, kind: 'meet' as const, stiff: true },
      { date: '2026-05-01', value: 315, kind: 'gym' as const, stiff: false },
    ];
    expect(relativeStrength(tests, bodyweightTrend(days, 'lb').points)).toEqual([
      { date: '2026-09-19', value: 350, kind: 'meet', bodyweight: 223, ratio: 1.57 },
    ]);
  });
});

describe('training over time', () => {
  it('counts sets per muscle per week, busiest muscle first', () => {
    const m = weeklyMuscles(sessions, exercises, '2026-11-16', '2026-11-29');
    expect(m.weeks).toEqual(['2026-11-16', '2026-11-23']);
    expect(m.rows).toEqual([
      { muscle: 'quads', values: [4, 1] },
      { muscle: 'lats', values: [2, 0] },
    ]);
  });

  it('summarises each block: best per lift and change, sets per week, days logged', () => {
    const blocks = [
      {
        id: 'b1',
        data: {
          athleteId: 'a',
          name: 'Meso 3',
          type: 'strength' as const,
          startDate: '2026-11-16',
          weeks: 2,
          daysPerWeek: 1,
          status: 'active' as const,
          days: [
            { week: 1, day: 1, date: '2026-11-18', items: [] },
            { week: 2, day: 1, date: '2026-11-25', items: [] },
            { week: 2, day: 2, date: '2026-11-27', items: [] },
          ],
        },
      },
    ];
    const linked = sessions.map((x) =>
      x.date === '2026-11-18' ? { ...x, planned: { blockId: 'b1', week: 1, day: 1 } } : x,
    );
    const [card] = blockCards(blocks, linked, exercises, 'lb', new Set(), '2026-11-26');
    expect(card).toMatchObject({
      name: 'Meso 3',
      endDate: '2026-11-27',
      plannedDays: 2,
      loggedDays: 1,
      mainSetsPerWeek: 2.5,
      change: { squat: null, bench: null, deadlift: null },
    });
    expect(card?.best.squat?.value).toBe(325.1);
  });
});

describe('review fixes', () => {
  const bench: Exercise = { ...squat, name: 'Bench', lift: 'bench', primary: ['chest'] };
  const withBench = new Map([...exercises, ['bn', bench]]);
  const benchDay = (date: string, load: number, stiff: boolean): Session => ({
    athleteId: 'a',
    date,
    type: 'normal',
    entries: [{ exerciseId: 'bn', sets: [s(load, 1, { rpe: 8 })] }],
    createdAt: `${date}T18:00:00.000Z`,
    ...(stiff ? { gear: { sleeves: 'stiff' as const } } : {}),
  });

  it('keeps knee sleeves out of bench: one estimate a week, the best', () => {
    const h = liftHistory(
      [benchDay('2026-11-16', 200, false), benchDay('2026-11-19', 210, true)],
      withBench,
      'bench',
      'lb',
      new Set(),
    );
    expect(h.estimates).toHaveLength(1);
    expect(h.estimates[0]).toMatchObject({ week: '2026-11-16', stiff: false });
    expect(h.estimates[0]?.value).toBeCloseTo(227.8, 1);
  });

  it('averages a running block’s sets over the weeks so far', () => {
    const blocks = [
      {
        id: 'b1',
        data: {
          athleteId: 'a',
          name: 'Meso',
          type: 'strength' as const,
          startDate: '2026-11-16',
          weeks: 4,
          daysPerWeek: 1,
          status: 'active' as const,
          days: [{ week: 1, day: 1, date: '2026-11-18', items: [] }],
        },
      },
    ];
    const linked = sessions.map((x) =>
      x.date === '2026-11-18' ? { ...x, planned: { blockId: 'b1', week: 1, day: 1 } } : x,
    );
    const [card] = blockCards(blocks, linked, exercises, 'lb', new Set(), '2026-11-20');
    // 4 squat sets in the first (and so far only) week, not spread over 4 planned weeks.
    expect(card?.mainSetsPerWeek).toBe(4);
  });

  it('counts skipped days apart from logged ones', () => {
    const blocks = [
      {
        id: 'b1',
        data: {
          athleteId: 'a',
          name: 'Meso',
          type: 'strength' as const,
          startDate: '2026-11-16',
          weeks: 1,
          daysPerWeek: 2,
          status: 'active' as const,
          days: [
            { week: 1, day: 1, date: '2026-11-18', items: [] },
            {
              week: 1,
              day: 2,
              date: '2026-11-19',
              items: [],
              skipped: { reason: 'sick' as const },
            },
          ],
        },
      },
    ];
    const linked = sessions.map((x) =>
      x.date === '2026-11-18' ? { ...x, planned: { blockId: 'b1', week: 1, day: 1 } } : x,
    );
    const [card] = blockCards(blocks, linked, exercises, 'lb', new Set(), '2026-11-20');
    expect(card).toMatchObject({ plannedDays: 2, loggedDays: 1, skippedDays: 1 });
  });
});

describe('speedTrend', () => {
  const pt = (date: string, load: number, repTime: number, max = false): SpeedPoint => ({
    date,
    load,
    reps: 1,
    repTime,
    stiff: false,
    max,
  });
  const earlier = [
    pt('2026-06-01', 250, 1.0),
    pt('2026-06-08', 270, 1.1),
    pt('2026-06-15', 290, 1.2),
  ];

  it('compares the middle rep time at a weight both periods lifted, grinds left out', () => {
    const recent = [
      pt('2026-11-02', 270, 1.08),
      pt('2026-11-09', 270, 1.0),
      pt('2026-11-12', 270, 1.02),
      pt('2026-11-16', 290, 1.14),
      // A max grind: shown, but it must not pull the comparison or the line.
      pt('2026-11-20', 330, 5.0, true),
    ];
    const t = speedTrend([...earlier, ...recent], '2026-11-27');
    expect(t.recent).toHaveLength(5);
    expect(t.earlier).toHaveLength(3);
    // 270 was lifted 4 times across both periods, more than 290 (2): read there.
    expect(t).toMatchObject({ at: 270, recentAt: 1.02, earlierAt: 1.1, diff: -0.08 });
    expect(t.recentFit?.hi).toBe(290);
  });

  it('says nothing like-for-like when no weight was lifted in both periods', () => {
    const elsewhere = [pt('2026-11-02', 260, 0.95), pt('2026-11-09', 280, 1.05)];
    expect(speedTrend([...earlier, ...elsewhere], '2026-11-27')).toMatchObject({
      at: null,
      diff: null,
    });
    // A shared weight that was only ever a max single doesn't count either.
    const onlyMax = [pt('2026-11-02', 290, 3.1, true)];
    expect(speedTrend([...earlier, ...onlyMax], '2026-11-27').at).toBeNull();
  });
});
