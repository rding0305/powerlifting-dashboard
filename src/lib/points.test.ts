import { describe, expect, it } from 'vitest';
import {
  datesBetween,
  habitStatuses,
  healthyPoints,
  loggingPoints,
  periodStart,
  rank,
  targetOn,
  walkWeek,
} from './points.js';
import type { DayLog, Session, Target } from './schemas.js';

// New York is UTC-5 in November; "T17:00:00Z" is noon there.
const DAY = '2026-11-20';
const ON_TIME = '2026-11-20T17:00:00Z';
const LATE = '2026-11-25T17:00:00Z'; // five days later

const day = (over: Partial<DayLog> = {}): DayLog => ({
  athleteId: 'a',
  date: DAY,
  firstEntered: {},
  ...over,
});

const full = (at: string): DayLog =>
  day({
    bodyweight: { value: 200, unit: 'lb' },
    calories: 2800,
    protein: 180,
    carbs: 300,
    fat: 80,
    steps: 11000,
    inclineWalk: { done: true, minutes: 30 },
    sleepHours: 8,
    firstEntered: {
      bodyweight: at,
      calories: at,
      protein: at,
      carbs: at,
      fat: at,
      steps: at,
      inclineWalk: at,
      sleepHours: at,
    },
  });

const session = (over: Partial<Session> = {}): Session => ({
  athleteId: 'a',
  date: DAY,
  type: 'normal',
  createdAt: ON_TIME,
  entries: [
    {
      exerciseId: 'squat',
      sets: [
        { load: { value: 250, unit: 'lb' }, reps: 2, tag: 'warm-up', made: true },
        { load: { value: 300, unit: 'lb' }, reps: 2, tag: 'working', made: true, repTime: 1.1 },
      ],
    },
  ],
  ...over,
});

const target: Target = {
  athleteId: 'a',
  effectiveFrom: '2026-11-01',
  calories: { min: 2600, max: 3000 },
  protein: { min: 170, max: 220 },
  carbs: { min: 250, max: 350 },
  fat: { min: 60, max: 90 },
  steps: { min: 10000 },
  inclineWalk: true,
  sleepHours: { min: 7, max: 9 },
};

describe('loggingPoints', () => {
  it('gives every point for a full day logged on time, capped at 8', () => {
    const p = loggingPoints(full(ON_TIME), [session()]);
    expect(p).toMatchObject({
      bodyweight: 1,
      nutrition: 1,
      steps: 1,
      inclineWalk: 1,
      sleep: 1,
      session: 2,
      setDetail: 1,
    });
    expect(p.total).toBe(8);
  });

  it('gives nothing for entries made more than 3 days after the day', () => {
    expect(loggingPoints(full(LATE), [session({ createdAt: LATE })]).total).toBe(0);
  });

  it('needs calories and all three macros for the nutrition point', () => {
    const partial = day({ calories: 2800, firstEntered: { calories: ON_TIME } });
    expect(loggingPoints(partial, []).nutrition).toBe(0);
  });

  it('gives the set-detail point only when every working set has RPE or a rep time', () => {
    const bare = session({
      entries: [
        {
          exerciseId: 'squat',
          sets: [{ load: { value: 300, unit: 'lb' }, reps: 2, tag: 'working', made: true }],
        },
      ],
    });
    expect(loggingPoints(null, [bare])).toMatchObject({ session: 2, setDetail: 0 });
  });

  it('gives no session points for an empty session', () => {
    expect(loggingPoints(null, [session({ entries: [] })]).session).toBe(0);
  });
});

describe('targetOn', () => {
  it('uses the latest target that started on or before the day, so later changes never rescore', () => {
    const later: Target = { ...target, effectiveFrom: '2026-11-21', steps: { min: 12000 } };
    expect(targetOn([target, later], DAY)).toBe(target);
    expect(targetOn([target, later], '2026-11-21')).toBe(later);
    expect(targetOn([later], DAY)).toBeNull();
  });
});

describe('habitStatuses', () => {
  it('marks hits, misses and blanks', () => {
    const s = habitStatuses(day({ calories: 3200, protein: 200, steps: 9000 }), target, {
      plannedToday: true,
      plannedDone: false,
    });
    expect(s).toMatchObject({
      calories: 'missed', // above the range: undereating and overeating both miss
      protein: 'hit',
      steps: 'missed',
      carbs: 'blank', // not logged
      plannedSession: 'missed',
    });
  });

  it('is blank when there is no target, never missed', () => {
    expect(
      habitStatuses(day({ calories: 100 }), null, { plannedToday: false, plannedDone: false }),
    ).toMatchObject({ calories: 'blank', plannedSession: 'blank' });
  });
});

describe('healthyPoints', () => {
  it('gives a point per target hit and 2 for the planned session done', () => {
    const p = healthyPoints(full(ON_TIME), target, { plannedToday: true, doneSession: session() });
    expect(p.total).toBe(7 + 2);
  });

  it('gives nothing for hits entered too late', () => {
    expect(
      healthyPoints(full(LATE), target, {
        plannedToday: true,
        doneSession: session({ createdAt: LATE }),
      }).total,
    ).toBe(0);
  });

  it('never scores bodyweight, whatever it does', () => {
    const p = healthyPoints(
      day({ bodyweight: { value: 180, unit: 'lb' }, firstEntered: { bodyweight: ON_TIME } }),
      target,
      { plannedToday: false, doneSession: null },
    );
    expect(p.total).toBe(0);
  });
});

describe('leaderboard helpers', () => {
  it('starts weeks on Monday, months on the 1st, years on January 1st', () => {
    expect(periodStart('week', '2026-11-26')).toBe('2026-11-23');
    expect(periodStart('month', '2026-11-26')).toBe('2026-11-01');
    expect(periodStart('year', '2026-11-26')).toBe('2026-01-01');
    expect(periodStart('all', '2026-11-26')).toBeNull();
  });

  it('ranks highest first and lets ties share a rank', () => {
    expect(
      rank(
        new Map([
          ['k', 10],
          ['r', 12],
          ['e', 10],
        ]),
      ),
    ).toEqual([
      { athleteId: 'r', points: 12, rank: 1 },
      { athleteId: 'e', points: 10, rank: 2 },
      { athleteId: 'k', points: 10, rank: 2 },
    ]);
  });

  it('lists every date in a range', () => {
    expect(datesBetween('2026-11-29', '2026-12-01')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
    ]);
  });
});

describe('walkWeek', () => {
  it('adds up the incline walks of the Monday-to-Sunday week, with the target at its end', () => {
    // 2026-11-20 is a Friday: its week is November 16 to 22.
    const walk = (date: string, minutes?: number, done = true) =>
      day({ date, inclineWalk: minutes === undefined ? { done } : { done, minutes } });
    const days = [
      walk('2026-11-15', 40), // the Sunday before
      walk('2026-11-16', 30),
      walk('2026-11-18'), // ticked, no minutes
      walk('2026-11-19', 20, false), // not done
      walk('2026-11-22', 25),
      walk('2026-11-23', 50), // the Monday after
      day({ date: '2026-11-17', steps: 9000 }),
    ];
    const targets: Target[] = [
      { athleteId: 'a', effectiveFrom: '2026-11-01', inclineWalkWeekMinutes: 120 },
      { athleteId: 'a', effectiveFrom: '2026-11-21', inclineWalkWeekMinutes: 150 },
    ];
    expect(walkWeek(days, targets, DAY)).toEqual({
      from: '2026-11-16',
      minutes: 55,
      walks: 3,
      withoutMinutes: 1,
      target: 150,
    });
    expect(walkWeek([], [], DAY)).toEqual({
      from: '2026-11-16',
      minutes: 0,
      walks: 0,
      withoutMinutes: 0,
      target: null,
    });
  });
});
