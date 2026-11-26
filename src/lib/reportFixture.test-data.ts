/**
 * A small training history for the report tests: one athlete in lb, a squat, a pause squat and a
 * curl, an active 4-week block (two days a week) and a drafted next block.
 */
import type { Athlete, Block, Exercise, LoggedSet, Session } from './schemas.js';

export const athlete = {
  id: 'a1',
  data: { name: 'Raymond', unit: 'lb', timedRep: 'last', archived: false } satisfies Athlete,
};

const ex = (name: string, over: Partial<Exercise>): Exercise => ({
  name,
  aliases: [],
  role: 'accessory',
  primary: [],
  secondary: [],
  loadType: 'barbell',
  defaultUnit: 'lb',
  ...over,
});

export const exercises = [
  { id: 'sq', data: ex('Squat', { role: 'competition', lift: 'squat', primary: ['quads'] }) },
  {
    id: 'psq',
    data: ex('Pause squat', { role: 'variation', lift: 'squat', aliases: ['Paused squat'] }),
  },
  { id: 'curl', data: ex('Curl', { primary: ['biceps'], loadType: 'dumbbell' }) },
];

const day = (week: number, d: number, date: string, items: Block['days'][number]['items']) => ({
  week,
  day: d,
  date,
  items,
});
const squat = (
  id: string,
  sets: number,
  value: number,
): Block['days'][number]['items'][number] => ({
  id,
  exerciseId: 'sq',
  sets,
  reps: { kind: 'fixed', n: 2 },
  load: { kind: 'weight', weight: { value, unit: 'lb' } },
  rpe: { min: 5, max: 6 },
  tag: 'working',
});

export const block: Block = {
  athleteId: 'a1',
  name: 'Mesocycle 3',
  type: 'strength',
  startDate: '2026-11-02',
  weeks: 4,
  daysPerWeek: 2,
  status: 'active',
  days: [
    day(1, 1, '2026-11-02', [squat('p11', 3, 295)]),
    day(1, 2, '2026-11-04', []),
    day(2, 1, '2026-11-09', [squat('p21', 3, 305)]),
    day(2, 2, '2026-11-11', []),
    day(3, 1, '2026-11-16', [squat('p31', 3, 315)]),
    day(3, 2, '2026-11-18', [squat('p32', 4, 300)]),
    day(4, 1, '2026-11-23', [squat('p41', 3, 320)]),
    day(4, 2, '2026-11-25', [squat('p42', 4, 305)]),
  ],
};

export const draft: Block = {
  athleteId: 'a1',
  name: 'Mesocycle 4',
  type: 'strength',
  startDate: '2026-11-30',
  weeks: 2,
  daysPerWeek: 1,
  status: 'draft',
  days: [day(1, 1, '2026-11-30', [squat('n11', 3, 325)]), day(2, 1, '2026-12-07', [])],
};

export const blocks = [
  { id: 'b1', data: block },
  { id: 'b2', data: draft },
];

const set = (value: number, reps: number, over: Partial<LoggedSet> = {}): LoggedSet => ({
  load: { value, unit: 'lb' },
  reps,
  tag: 'working',
  made: true,
  ...over,
});

const session = (
  id: string,
  date: string,
  entries: Session['entries'],
  over: Partial<Session> = {},
) => ({
  id,
  data: {
    athleteId: 'a1',
    date,
    type: 'normal',
    entries,
    createdAt: `${date}T17:00:00.000Z`,
    ...over,
  } satisfies Session,
});

export const sessions = [
  session(
    's-w2',
    '2026-11-09',
    [
      {
        exerciseId: 'sq',
        prescriptionId: 'p21',
        sets: [set(305, 2, { rpe: 6 }), set(305, 2, { rpe: 6 })],
      },
    ],
    { planned: { blockId: 'b1', week: 2, day: 1 } },
  ),
  session(
    's-w3',
    '2026-11-16',
    [
      {
        exerciseId: 'sq',
        prescriptionId: 'p31',
        sets: [
          set(225, 3, { tag: 'warm-up' }),
          set(315, 2, { rpe: 6, repTime: 0.8 }),
          set(315, 2, { rpe: 6.5, repTime: 0.84 }),
          set(315, 2, { rpe: 7, repTime: 0.9 }),
          set(365, 1, { rpe: 8, tag: 'top' }),
        ],
      },
      {
        exerciseId: 'curl',
        sets: [set(40, 12, { rpe: 9 }), set(40, 10, { rpe: 10 }), set(40, 10)],
      },
    ],
    {
      planned: { blockId: 'b1', week: 3, day: 1 },
      pain: { where: 'left knee', what: 'ache on the way down' },
      cardioMinutes: 30,
      bodyweight: { value: 200, unit: 'lb' },
    },
  ),
];
