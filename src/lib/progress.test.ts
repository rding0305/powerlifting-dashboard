import { describe, expect, it } from 'vitest';
import { scorer, standings } from './board.js';
import { chartPercent } from './e1rm.js';
import {
  amrapIds,
  blockBests,
  liftDrift,
  liftWeeks,
  muscleWeek,
  weeksBetween,
} from './progress.js';
import type { Block, DayLog, Exercise, LoggedSet, Session, Target } from './schemas.js';

const ex = (over: Partial<Exercise>): Exercise => ({
  name: 'Squat',
  aliases: [],
  role: 'competition',
  lift: 'squat',
  primary: ['quads'],
  secondary: ['glutes'],
  loadType: 'barbell',
  defaultUnit: 'lb',
  ...over,
});

const exercises = new Map<string, Exercise>([
  ['sq', ex({})],
  ['psq', ex({ name: 'Paused Squat', role: 'variation' })],
  [
    'curl',
    ex({ name: 'Curl', role: 'accessory', lift: undefined, primary: ['biceps'], secondary: [] }),
  ],
]);

const set = (over: Partial<LoggedSet> = {}): LoggedSet => ({
  load: { value: 300, unit: 'lb' },
  reps: 1,
  tag: 'working',
  made: true,
  ...over,
});

const session = (
  date: string,
  entries: Session['entries'],
  over: Partial<Session> = {},
): Session => ({
  athleteId: 'a',
  date,
  type: 'normal',
  createdAt: `${date}T20:00:00Z`,
  entries,
  ...over,
});

describe('weeksBetween', () => {
  it('lists Mondays from the week of the start', () => {
    expect(weeksBetween('2026-11-04', '2026-11-17')).toEqual([
      '2026-11-02',
      '2026-11-09',
      '2026-11-16',
    ]);
  });
});

describe('liftWeeks', () => {
  const sessions = [
    session('2026-11-02', [
      { exerciseId: 'sq', sets: [set({ reps: 1, rpe: 10 })] },
      // A variation counts toward sets but never toward the squat e1RM.
      { exerciseId: 'psq', sets: [set({ load: { value: 400, unit: 'lb' }, reps: 1, rpe: 10 })] },
    ]),
    session('2026-11-11', [
      { exerciseId: 'sq', sets: [set({ reps: 3, rpe: 8, load: { value: 270, unit: 'lb' } })] },
    ]),
  ];

  it('gives the best competition-lift e1RM, tested singles and sets per week', () => {
    const w = liftWeeks(sessions, exercises, '2026-11-02', '2026-11-22', 'lb');
    expect(w.weeks).toEqual(['2026-11-02', '2026-11-09', '2026-11-16']);
    expect(w.e1rm.squat[0]).toBe(300);
    expect(w.tested.squat).toEqual([300, null, null]);
    // 3 @ 8 reads as 5 at RPE 10 on the chart.
    expect(w.e1rm.squat[1]).toBeCloseTo((270 * 100) / (chartPercent(3, 8) ?? 1), 1);
    expect(w.e1rm.squat[2]).toBeNull();
    expect(w.sets.squat).toEqual([2, 1, 0]);
    expect(w.e1rm.bench).toEqual([null, null, null]);
  });
});

describe('AMRAP sets', () => {
  it('make an e1RM when logged against an AMRAP prescription, even without an RPE', () => {
    const block: Block = {
      athleteId: 'a',
      name: 'B',
      type: 'strength',
      startDate: '2026-11-02',
      weeks: 1,
      daysPerWeek: 1,
      status: 'active',
      days: [
        {
          week: 1,
          day: 1,
          items: [
            {
              id: 'rx',
              exerciseId: 'sq',
              sets: 1,
              reps: { kind: 'amrap' },
              load: { kind: 'open' },
              tag: 'working',
            },
          ],
        },
      ],
    };
    const amrap = amrapIds([{ id: 'b', data: block }]);
    const s = [
      session('2026-11-02', [
        {
          exerciseId: 'sq',
          prescriptionId: 'rx',
          sets: [set({ reps: 6, load: { value: 300, unit: 'lb' } })],
        },
      ]),
    ];
    expect(liftWeeks(s, exercises, '2026-11-02', '2026-11-08', 'lb').e1rm.squat).toEqual([null]);
    expect(liftWeeks(s, exercises, '2026-11-02', '2026-11-08', 'lb', amrap).e1rm.squat).toEqual([
      360,
    ]);
  });
});

describe('muscleWeek', () => {
  it('compares the week with the four before, primary 1 and secondary 0.5', () => {
    const sessions = [
      session('2026-10-20', [{ exerciseId: 'sq', sets: [set(), set(), set(), set()] }]),
      session('2026-11-16', [
        { exerciseId: 'sq', sets: [set(), set()] },
        { exerciseId: 'curl', sets: [set()] },
      ]),
    ];
    const rows = muscleWeek(sessions, exercises, '2026-11-16');
    expect(rows).toEqual([
      { muscle: 'quads', thisWeek: 2, average: 1 },
      { muscle: 'glutes', thisWeek: 1, average: 0.5 },
      { muscle: 'biceps', thisWeek: 1, average: 0 },
    ]);
  });

  it('has no average without earlier sessions', () => {
    const rows = muscleWeek(
      [session('2026-11-16', [{ exerciseId: 'sq', sets: [set()] }])],
      exercises,
      '2026-11-16',
    );
    expect(rows[0]?.average).toBeNull();
  });
});

describe('blockBests', () => {
  const block = (name: string, startDate: string): Block => ({
    athleteId: 'a',
    name,
    type: 'strength',
    startDate,
    weeks: 1,
    daysPerWeek: 1,
    status: 'done',
    days: [],
  });
  it('takes the best e1RM from sessions logged against each block, newest first', () => {
    const rows = blockBests(
      [
        { id: 'b1', data: block('Meso 1', '2026-10-01') },
        { id: 'b2', data: block('Meso 2', '2026-11-01') },
        { id: 'b3', data: block('Empty', '2026-12-01') },
      ],
      [
        // Unplanned, but inside Meso 1's dates (it runs a week from its start).
        session('2026-10-05', [
          { exerciseId: 'sq', sets: [set({ load: { value: 310, unit: 'lb' }, rpe: 10 })] },
        ]),
        session('2026-10-02', [{ exerciseId: 'sq', sets: [set({ rpe: 10 })] }], {
          planned: { blockId: 'b1', week: 1, day: 1 },
        }),
        session(
          '2026-11-02',
          [{ exerciseId: 'sq', sets: [set({ load: { value: 140, unit: 'kg' }, rpe: 10 })] }],
          {
            planned: { blockId: 'b2', week: 1, day: 1 },
          },
        ),
      ],
      exercises,
      'lb',
    );
    expect(rows.map((r) => [r.name, r.best.squat?.value, r.best.squat?.source])).toEqual([
      ['Meso 2', 308.6, 'tested'],
      ['Meso 1', 310, 'tested'],
    ]);
  });
});

describe('liftDrift', () => {
  it('picks the load repeated in the most weeks for each competition lift', () => {
    const at = (date: string, rpe: number, repTime: number) =>
      session(date, [
        {
          exerciseId: 'sq',
          sets: [set({ reps: 3, rpe, repTime, load: { value: 280, unit: 'lb' } })],
        },
      ]);
    const d = liftDrift(
      [at('2026-11-03', 8, 1.2), at('2026-11-10', 7.5, 1.1), at('2026-11-17', 7, 1.0)],
      exercises,
      '2026-11-22',
    );
    expect(d.squat).toMatchObject({
      exerciseName: 'Squat',
      reps: 3,
      rpeChange: -1,
      repTimeChange: -0.2,
    });
    expect(d.bench).toBeNull();
  });
});

describe('board', () => {
  const ON = (date: string) => `${date}T17:00:00Z`;
  const log = (
    athleteId: string,
    date: string,
    over: Partial<DayLog> = {},
  ): { id: string; data: DayLog } => ({
    id: `${athleteId}${date}`,
    data: { athleteId, date, firstEntered: {}, ...over },
  });
  const target: Target = { athleteId: 'a', effectiveFrom: '2026-11-01', steps: { min: 10000 } };
  const plan: Block = {
    athleteId: 'a',
    name: 'Old',
    type: 'strength',
    startDate: '2026-11-16',
    weeks: 1,
    daysPerWeek: 1,
    status: 'done',
    days: [{ week: 1, day: 1, date: '2026-11-16', items: [] }],
  };
  const s = scorer({
    days: [
      log('a', '2026-11-16', { steps: 12000, firstEntered: { steps: ON('2026-11-16') } }),
      log('b', '2026-11-16', { steps: 3000, firstEntered: { steps: ON('2026-11-16') } }),
    ],
    sessions: [
      {
        id: 's1',
        // Done a day late still counts as the planned session.
        data: session('2026-11-17', [{ exerciseId: 'sq', sets: [set({ rpe: 8 })] }], {
          planned: { blockId: 'p', week: 1, day: 1 },
        }),
      },
    ],
    targets: [{ id: 't', data: target }],
    blocks: [{ id: 'p', data: plan }],
  });

  it('scores a finished block’s planned day done within a day', () => {
    const day = s.day('a', '2026-11-16');
    expect(day.statuses.plannedSession).toBe('hit');
    expect(day.statuses.steps).toBe('hit');
    expect(day.healthy.total).toBe(3);
    expect(s.firstDate).toBe('2026-11-16');
  });

  it('ranks with a breakdown, ties sharing a rank', () => {
    const logging = standings(s, ['a', 'b'], 'logging', '2026-11-16', '2026-11-17');
    expect(logging.map((r) => [r.athleteId, r.points, r.rank])).toEqual([
      ['a', 4, 1],
      ['b', 1, 2],
    ]);
    expect(logging[0]?.breakdown).toEqual([
      ['Sessions', 2],
      ['Steps', 1],
      ['RPE or rep time on every set', 1],
    ]);
    const healthy = standings(s, ['a', 'b'], 'healthy', '2026-11-18', '2026-11-18');
    expect(healthy.map((r) => r.rank)).toEqual([1, 1]);
  });
  it('leaves a planned session unjudged until the day after it has passed', () => {
    const t = scorer({
      days: [],
      sessions: [],
      targets: [{ id: 't', data: target }],
      blocks: [{ id: 'p', data: plan }],
      today: '2026-11-17',
    });
    // Planned on the 16th, not done: it can still be done on the 17th, so not missed yet.
    expect(t.day('a', '2026-11-16').statuses.plannedSession).toBe('blank');
    const later = scorer({
      days: [],
      sessions: [],
      targets: [{ id: 't', data: target }],
      blocks: [{ id: 'p', data: plan }],
      today: '2026-11-18',
    });
    expect(later.day('a', '2026-11-16').statuses.plannedSession).toBe('missed');
  });

  it('doesn’t score a skipped planned day either way, unless it was done after all', () => {
    const skippedPlan: Block = {
      ...plan,
      days: [
        { week: 1, day: 1, date: '2026-11-16', items: [], skipped: { reason: 'sick' } },
        { week: 1, day: 2, date: '2026-11-20', items: [], skipped: { reason: 'travel' } },
      ],
      daysPerWeek: 2,
    };
    const t = scorer({
      days: [],
      sessions: [
        {
          id: 's1',
          data: session('2026-11-16', [], { planned: { blockId: 'p', week: 1, day: 1 } }),
        },
      ],
      targets: [{ id: 't', data: target }],
      blocks: [{ id: 'p', data: skippedPlan }],
    });
    expect(t.day('a', '2026-11-16').statuses.plannedSession).toBe('hit');
    expect(t.day('a', '2026-11-20').statuses.plannedSession).toBe('blank');
    expect(t.day('a', '2026-11-20').healthy.total).toBe(0);
  });
});
