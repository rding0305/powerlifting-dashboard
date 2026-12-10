import { describe, expect, it } from 'vitest';
import { accessoryHistory, accessoryOptions } from './accessories.js';
import type { Exercise, LoggedSet, Session } from './schemas.js';

const lb = (value: number) => ({ value, unit: 'lb' as const });
const kg = (value: number) => ({ value, unit: 'kg' as const });
const accessory = (name: string, loadType: Exercise['loadType']): Exercise => ({
  name,
  aliases: [],
  role: 'accessory',
  primary: ['lats'],
  secondary: [],
  loadType,
  defaultUnit: 'lb',
});
const exercises = new Map<string, Exercise>([
  [
    'sq',
    {
      name: 'Squat',
      aliases: [],
      role: 'competition',
      lift: 'squat',
      primary: ['quads'],
      secondary: [],
      loadType: 'barbell',
      defaultUnit: 'lb',
    },
  ],
  ['row', accessory('DB Row', 'dumbbell')],
  ['curl', accessory('Curl', 'barbell')],
  ['pull', accessory('Pull-up', 'bodyweight')],
]);

const set = (load: number | null, reps: number, extra: Partial<LoggedSet> = {}): LoggedSet => ({
  load: load === null ? null : lb(load),
  reps,
  tag: 'working',
  made: true,
  ...extra,
});
const session = (date: string, entries: [string, LoggedSet[]][]): Session => ({
  athleteId: 'a',
  date,
  type: 'normal',
  entries: entries.map(([exerciseId, sets]) => ({ exerciseId, sets })),
  createdAt: `${date}T18:00:00.000Z`,
});

describe('accessoryOptions', () => {
  it('lists accessories with a working set, most recently trained first', () => {
    const sessions = [
      session('2026-11-01', [
        ['sq', [set(300, 5)]],
        ['row', [set(110, 9)]],
        ['curl', [set(60, 10)]],
      ]),
      session('2026-11-08', [['row', [set(115, 6)]]]),
      session('2026-11-09', [['pull', [set(45, 5, { tag: 'warm-up' })]]]),
    ];
    expect(accessoryOptions(sessions, exercises)).toEqual([
      { id: 'row', name: 'DB Row', last: '2026-11-08', sessions: 2 },
      { id: 'curl', name: 'Curl', last: '2026-11-01', sessions: 1 },
    ]);
  });
});

describe('accessoryHistory', () => {
  it('estimates each session from its best set of 10 reps or fewer (Epley)', () => {
    const sessions = [
      session('2026-11-08', [
        [
          'row',
          [set(90, 10, { tag: 'warm-up' }), set(115, 6), set(115, 5), set(130, 3, { made: false })],
        ],
      ]),
      session('2026-11-01', [['row', [set(100, 12), set(110, 9)]]]),
    ];
    const out = accessoryHistory(sessions, 'row', exercises, 'lb');
    expect(out).toEqual([
      // 110 × (1 + 9/30) = 143; the 12-rep set is left out of the estimate.
      { date: '2026-11-01', top: { load: lb(110), reps: 9 }, estimate: 143, sets: 2 },
      // 130 × 3 then a miss: the 3 reps done count, 130 × (1 + 3/30) = 143; the warm-up doesn't.
      { date: '2026-11-08', top: { load: lb(130), reps: 3 }, estimate: 143, sets: 3 },
    ]);
  });

  it('shows the heaviest set without an estimate when every set is over 10 reps', () => {
    const sessions = [session('2026-11-01', [['curl', [set(50, 15), set(55, 12), set(55, 11)]]])];
    expect(accessoryHistory(sessions, 'curl', exercises, 'lb')).toEqual([
      { date: '2026-11-01', top: { load: lb(55), reps: 12 }, estimate: null, sets: 3 },
    ]);
  });

  it('gives the estimate in the athlete’s unit and keeps the load as entered', () => {
    const sessions = [
      session('2026-11-01', [['curl', [set(null, 0), { ...set(0, 6), load: kg(30) }]]]),
    ];
    const [only] = accessoryHistory(sessions, 'curl', exercises, 'lb');
    // 30 kg × 1.2 = 36 kg = 79.4 lb.
    expect(only?.estimate).toBe(79.4);
    expect(only?.top).toEqual({ load: kg(30), reps: 6 });
  });

  it('makes no estimate for bodyweight work and keeps the most added weight, then reps', () => {
    const sessions = [
      session('2026-11-01', [['pull', [set(null, 12), set(25, 5), set(25, 6)]]]),
      session('2026-11-08', [['pull', [set(null, 10), set(null, 12)]]]),
    ];
    expect(accessoryHistory(sessions, 'pull', exercises, 'lb')).toEqual([
      { date: '2026-11-01', top: { load: lb(25), reps: 6 }, estimate: null, sets: 3 },
      { date: '2026-11-08', top: { load: null, reps: 12 }, estimate: null, sets: 2 },
    ]);
  });

  it('joins two entries of the exercise in one session', () => {
    const sessions = [
      session('2026-11-01', [
        ['row', [set(100, 8)]],
        ['row', [set(110, 8)]],
      ]),
    ];
    expect(accessoryHistory(sessions, 'row', exercises, 'lb')).toEqual([
      { date: '2026-11-01', top: { load: lb(110), reps: 8 }, estimate: 139.3, sets: 2 },
    ]);
  });
});
