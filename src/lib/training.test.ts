import { describe, expect, it } from 'vitest';
import type { Block, Exercise, LoggedSet, Session } from './schemas.js';
import {
  daysCompliance,
  drift,
  intensityGuidePercent,
  sessionClimbs,
  setPercentOfE1rm,
  volume,
  weekCompliance,
} from './training.js';
import { KG_PER_LB } from './units.js';

const exercises = new Map<string, Exercise>([
  [
    'squat',
    {
      name: 'Low Bar Squat',
      aliases: [],
      role: 'competition',
      lift: 'squat',
      primary: ['quads', 'glutes'],
      secondary: ['adductors'],
      loadType: 'barbell',
      defaultUnit: 'lb',
    },
  ],
  [
    'paused',
    {
      name: 'Paused Squat',
      aliases: [],
      role: 'variation',
      lift: 'squat',
      primary: ['quads'],
      secondary: [],
      loadType: 'barbell',
      defaultUnit: 'lb',
    },
  ],
  [
    'legext',
    {
      name: 'Leg Extensions',
      aliases: [],
      role: 'accessory',
      primary: ['quads'],
      secondary: [],
      loadType: 'machine',
      defaultUnit: 'lb',
    },
  ],
]);

const lb = (value: number) => ({ value, unit: 'lb' as const });
const set = (over: Partial<LoggedSet>): LoggedSet => ({
  load: lb(250),
  reps: 4,
  tag: 'working',
  made: true,
  ...over,
});
const session = (date: string, entries: Session['entries'], over: Partial<Session> = {}) =>
  ({
    athleteId: 'a',
    date,
    type: 'normal',
    entries,
    createdAt: `${date}T20:00:00Z`,
    ...over,
  }) satisfies Session;

describe('intensity guide', () => {
  it('is 80% minus 2% per rep', () => {
    expect(intensityGuidePercent(2)).toBe(76);
    expect(intensityGuidePercent(3)).toBe(74);
  });

  it('expresses a set as a share of e1RM', () => {
    expect(setPercentOfE1rm(set({ load: { value: 76, unit: 'kg' } }), 100)).toBeCloseTo(76, 9);
    expect(setPercentOfE1rm(set({ load: null }), 100)).toBeNull();
    expect(setPercentOfE1rm(set({}), null)).toBeNull();
  });
});

describe('volume', () => {
  const sessions = [
    session('2026-11-25', [
      {
        exerciseId: 'squat',
        sets: [
          set({ tag: 'warm-up', reps: 5, load: lb(135) }),
          set({ tag: 'top', reps: 1, load: lb(310) }),
          set({}),
          set({}),
          set({ made: false }),
        ],
      },
      { exerciseId: 'paused', sets: [set({ load: lb(240), reps: 3 })] },
      { exerciseId: 'legext', sets: [set({ load: lb(240), reps: 8 }), set({ reps: 8 })] },
    ]),
    session('2026-11-30', [{ exerciseId: 'squat', sets: [set({})] }]),
  ];

  it('counts working sets per lift with variations, leaving out warm-ups and other dates', () => {
    const v = volume(sessions, exercises, '2026-11-23', '2026-11-29');
    expect(v.lifts.squat.sets).toBe(5); // top + 2 + missed + paused
    expect(v.lifts.bench.sets).toBe(0);
    expect(v.accessorySets).toBe(2);
  });

  it('adds tonnage in kg for reps done, including the reps before a miss', () => {
    const v = volume(sessions, exercises, '2026-11-23', '2026-11-29');
    const lbs = 310 * 1 + 250 * 4 * 3 + 240 * 3;
    expect(v.lifts.squat.tonnageKg).toBeCloseTo(lbs * KG_PER_LB, 6);
  });

  it('counts primary muscles as 1 set and secondary as half', () => {
    const v = volume(sessions, exercises, '2026-11-23', '2026-11-29');
    expect(v.muscles.quads).toBe(7); // 4 squat + 1 paused + 2 leg ext
    expect(v.muscles.glutes).toBe(4);
    expect(v.muscles.adductors).toBe(2);
  });
});

describe('sessionClimbs (stop when RPE climbs 1–2 at the same weight and reps)', () => {
  it('reports RPE and rep-time climb from first to last set at the same weight and reps', () => {
    const [climb] = sessionClimbs(
      session('2026-11-25', [
        {
          exerciseId: 'squat',
          sets: [
            set({ rpe: 6, repTime: 1.05 }),
            set({ rpe: 6.5, repTime: 1.08 }),
            set({ rpe: 7, repTime: 1.2 }),
          ],
        },
      ]),
      exercises,
    );
    expect(climb).toMatchObject({ sets: 3, rpeClimb: 1, repTimeClimb: 0.15, fatigued: true });
  });

  const timed = (exerciseId: string, ...times: (number | undefined)[]) =>
    sessionClimbs(
      session('2026-11-25', [
        {
          exerciseId,
          sets: times.map((repTime) => set(repTime === undefined ? {} : { repTime })),
        },
      ]),
      exercises,
    )[0]?.fatigued;

  it('never calls one slow set fatigue, whichever set it was', () => {
    expect(timed('squat', 1.1, 1.3)).toBe(false);
    expect(timed('squat', 1.1, 1.1, 1.3)).toBe(false);
    expect(timed('squat', 1.1, 1.3, 1.1, 1.1)).toBe(false);
    expect(timed('squat', 1.1, 1.3, 1.1, 1.3)).toBe(false);
  });

  it('calls two sets in a row at the line fatigue: 0.075 s on squats, 0.05 s elsewhere', () => {
    expect(timed('squat', 1.1, 1.17, 1.17)).toBe(false);
    expect(timed('squat', 1.1, 1.175, 1.175)).toBe(true);
    expect(timed('paused', 1.1, 1.17, 1.17)).toBe(false);
    expect(timed('legext', 1.1, 1.14, 1.14)).toBe(false);
    expect(timed('legext', 1.1, 1.15, 1.15)).toBe(true);
  });

  it('counts a slowdown that two sets confirmed even if the last set was faster', () => {
    expect(timed('squat', 1.1, 1.2, 1.2, 1.1)).toBe(true);
  });

  it('needs the next set to be timed and slow: an untimed set between confirms nothing', () => {
    expect(timed('squat', 1.1, 1.2, undefined, 1.2)).toBe(false);
    expect(timed('squat', undefined, 1.2, 1.2)).toBe(false);
  });

  it('skips a weight done only once, and warm-ups', () => {
    expect(
      sessionClimbs(
        session('2026-11-25', [
          {
            exerciseId: 'squat',
            sets: [set({ tag: 'warm-up' }), set({ tag: 'warm-up' }), set({})],
          },
        ]),
        exercises,
      ),
    ).toEqual([]);
  });
});

describe('drift across weeks', () => {
  it('follows RPE and rep time at the same load and reps, week by week', () => {
    const [d] = drift(
      [
        session('2026-11-11', [{ exerciseId: 'squat', sets: [set({ rpe: 6, repTime: 1.1 })] }]),
        session('2026-11-18', [
          { exerciseId: 'squat', sets: [set({ load: lb(252.5), rpe: 7, repTime: 1.2 })] },
        ]),
        session('2026-11-25', [{ exerciseId: 'squat', sets: [set({ rpe: 7.5, repTime: 1.3 })] }]),
      ],
      'squat',
    );
    expect(d?.points.map((p) => p.week)).toEqual(['2026-11-09', '2026-11-16', '2026-11-23']);
    expect(d?.rpeChange).toBe(1.5);
    expect(d?.repTimeChange).toBe(0.2);
  });

  it('ignores loads seen in only one week and different rep counts', () => {
    expect(
      drift(
        [
          session('2026-11-11', [{ exerciseId: 'squat', sets: [set({ reps: 4 })] }]),
          session('2026-11-18', [{ exerciseId: 'squat', sets: [set({ reps: 3 })] }]),
        ],
        'squat',
      ),
    ).toEqual([]);
  });
});

describe('weekCompliance', () => {
  const block: Block = {
    athleteId: 'a',
    name: 'Meso 4',
    type: 'strength',
    startDate: '2026-11-23',
    weeks: 3,
    daysPerWeek: 2,
    status: 'active',
    days: [
      {
        week: 1,
        day: 1,
        items: [
          {
            id: 'rx1',
            exerciseId: 'squat',
            sets: 3,
            reps: { kind: 'fixed', n: 4 },
            load: { kind: 'weight', weight: lb(250) },
            tag: 'back-off',
          },
        ],
      },
      { week: 1, day: 2, items: [] },
      { week: 2, day: 1, items: [] },
    ],
  };

  it('counts a planned last warm-up as done once it is logged', () => {
    const [first, ...rest] = block.days;
    const [line] = first?.items ?? [];
    if (!first || !line) throw new Error('test setup: missing plan line');
    const warmUp = { ...line, sets: 1, tag: 'last-warm-up' as const };
    const planned = { ...block, days: [{ ...first, items: [warmUp] }, ...rest] };
    const entry = {
      exerciseId: 'squat',
      prescriptionId: 'rx1',
      sets: [set({ load: lb(210), reps: 1, tag: 'last-warm-up' })],
    };
    const [done] = weekCompliance('b1', planned, 1, [
      session('2026-11-23', [entry], { planned: { blockId: 'b1', week: 1, day: 1 } }),
    ]).prescriptions;
    expect(done).toMatchObject({ plannedSets: 1, loggedSets: 1 });
  });

  it('compares back-offs planned off the single with the share of the single made that day', () => {
    const [first, ...rest] = block.days;
    const [line] = first?.items ?? [];
    if (!first || !line) throw new Error('test setup: missing plan line');
    const load = { kind: 'ofSingle' as const, percent: 85, roundTo: 5 as const };
    const planned = { ...block, days: [{ ...first, items: [{ ...line, load }] }, ...rest] };
    const backOffs = {
      exerciseId: 'squat',
      prescriptionId: 'rx1',
      sets: [set({ load: lb(195), reps: 4 })],
    };
    const single = { exerciseId: 'squat', sets: [set({ load: lb(225), reps: 1, tag: 'top' })] };
    const diff = (entries: Session['entries']) =>
      weekCompliance('b1', planned, 1, [
        session('2026-11-23', entries, { planned: { blockId: 'b1', week: 1, day: 1 } }),
      ]).prescriptions[0]?.loadDiffKg;
    // 85% of 225 is 190; 195 was lifted.
    expect(diff([single, backOffs])).toBeCloseTo(5 * KG_PER_LB, 2);
    expect(diff([backOffs])).toBeNull();
    // With no single planned that day, the week's earlier one counts.
    const monday = session('2026-11-21', [single]);
    const wednesday = session('2026-11-23', [backOffs], {
      planned: { blockId: 'b1', week: 1, day: 1 },
    });
    expect(
      weekCompliance('b1', planned, 1, [monday, wednesday]).prescriptions[0]?.loadDiffKg,
    ).toBeCloseTo(5 * KG_PER_LB, 2);
  });

  it('counts logged and missed days and sets against the prescription', () => {
    const c = weekCompliance('b1', block, 1, [
      session(
        '2026-11-23',
        [
          {
            exerciseId: 'squat',
            prescriptionId: 'rx1',
            sets: [set({ load: lb(255) }), set({ load: lb(255) })],
          },
        ],
        { planned: { blockId: 'b1', week: 1, day: 1 } },
      ),
    ]);
    expect(c).toMatchObject({ plannedDays: 2, loggedDays: 1, missedDays: [2] });
    expect(c.prescriptions[0]).toMatchObject({ plannedSets: 3, loggedSets: 2 });
    expect(c.prescriptions[0]?.loadDiffKg).toBeCloseTo(5 * KG_PER_LB, 2);
  });

  it('counts a skipped day as skipped, not missed, unless it was logged after all', () => {
    const skippedBlock: Block = {
      ...block,
      days: block.days.map((d) =>
        d.week === 1 ? { ...d, skipped: { reason: 'pain', note: 'Sore back' } } : d,
      ),
    };
    const c = weekCompliance('b1', skippedBlock, 1, [
      session('2026-11-23', [], { planned: { blockId: 'b1', week: 1, day: 1 } }),
    ]);
    expect(c).toMatchObject({
      plannedDays: 2,
      loggedDays: 1,
      missedDays: [],
      skippedDays: [{ day: 2, reason: 'pain', note: 'Sore back' }],
    });
    // Day 1 was done anyway, so its prescription still counts; nothing from day 2 does.
    expect(c.prescriptions.map((p) => p.prescriptionId)).toEqual(['rx1']);
    expect(daysCompliance('b1', skippedBlock.days, []).prescriptions).toEqual([]);
    expect(daysCompliance('b1', skippedBlock.days, []).skippedDays).toEqual([
      { week: 1, day: 1, date: null, reason: 'pain', note: 'Sore back' },
      { week: 1, day: 2, date: null, reason: 'pain', note: 'Sore back' },
    ]);
  });

  it('compares a line planned as steps from last time with the session before', () => {
    const stepBlock: Block = {
      ...block,
      days: [
        {
          week: 1,
          day: 1,
          items: [
            {
              id: 'rx9',
              exerciseId: 'pulldown',
              sets: 2,
              reps: { kind: 'fixed', n: 10 },
              load: { kind: 'step', steps: 1 },
              tag: 'working',
            },
          ],
        },
      ],
    };
    const done = session(
      '2026-11-23',
      [
        {
          exerciseId: 'pulldown',
          prescriptionId: 'rx9',
          sets: [set({ load: lb(90) }), set({ load: lb(100) })],
        },
      ],
      { planned: { blockId: 'b1', week: 1, day: 1 } },
    );
    const earlier = [
      session('2026-11-09', [{ exerciseId: 'pulldown', sets: [set({ load: lb(70) })] }]),
      session('2026-11-16', [
        {
          exerciseId: 'pulldown',
          sets: [set({ load: lb(120), tag: 'warm-up' }), set({ load: lb(90) })],
        },
      ]),
      // Another athlete's session and a later one don't count.
      session('2026-11-20', [{ exerciseId: 'pulldown', sets: [set({ load: lb(200) })] }], {
        athleteId: 'b',
      }),
      session('2026-11-30', [{ exerciseId: 'pulldown', sets: [set({ load: lb(110) })] }]),
    ];
    const step = weekCompliance('b1', stepBlock, 1, [...earlier, done]).prescriptions[0]?.step;
    expect(step?.planned).toBe(1);
    expect(step?.fromKg).toBeCloseTo(90 * KG_PER_LB, 4);
    expect(step?.toKg).toBeCloseTo(100 * KG_PER_LB, 4);
    // Nothing earlier to count from, or a line with a planned weight: no step to compare.
    expect(weekCompliance('b1', stepBlock, 1, [done]).prescriptions[0]).toMatchObject({
      step: null,
      loadDiffKg: null,
    });
    expect(weekCompliance('b1', block, 1, []).prescriptions[0]?.step).toBeNull();
  });

  it('notes an exercise done instead of the planned one, without counting it as planned sets', () => {
    const c = weekCompliance('b1', block, 1, [
      session(
        '2026-11-23',
        [{ exerciseId: 'pushdown', replaces: 'rx1', sets: [set({}), set({})] }],
        {
          planned: { blockId: 'b1', week: 1, day: 1 },
        },
      ),
    ]);
    expect(c.prescriptions[0]).toMatchObject({
      prescriptionId: 'rx1',
      loggedSets: 0,
      swappedFor: 'pushdown',
      swappedSets: 2,
      loadDiffKg: null,
    });
  });

  it('counts a swap as the plan once the plan line names that exercise', () => {
    // rx1 is planned as squat; a saved swap to squat (the plan was fixed after the fact).
    const c = weekCompliance('b1', block, 1, [
      session('2026-11-23', [{ exerciseId: 'squat', replaces: 'rx1', sets: [set({}), set({})] }], {
        planned: { blockId: 'b1', week: 1, day: 1 },
      }),
    ]);
    expect(c.prescriptions[0]).toMatchObject({ loggedSets: 2, swappedFor: null, swappedSets: 0 });
  });

  it('ignores sessions linked to another block', () => {
    const c = weekCompliance('b1', block, 1, [
      session('2026-11-23', [], { planned: { blockId: 'other', week: 1, day: 1 } }),
    ]);
    expect(c.loggedDays).toBe(0);
  });
});
