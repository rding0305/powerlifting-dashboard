import { describe, expect, it } from 'vitest';
import { dayGrid, liftRows } from './planViews.js';
import type { Block, Exercise, Prescription, Session } from './schemas.js';

const lb = (value: number) => ({ value, unit: 'lb' as const });
const ex = (name: string, lift?: 'squat' | 'bench'): Exercise => ({
  name,
  aliases: [],
  role: lift ? (name === 'Squat' || name === 'Bench' ? 'competition' : 'variation') : 'accessory',
  ...(lift ? { lift } : {}),
  primary: [],
  secondary: [],
  loadType: 'barbell',
  defaultUnit: 'lb',
});
const exercises = new Map<string, Exercise>([
  ['sq', ex('Squat', 'squat')],
  ['psq', ex('Paused Squat', 'squat')],
  ['row', ex('DB Row')],
]);
const rx = (
  id: string,
  exerciseId: string,
  sets: number,
  reps: number,
  load: number | null,
  tag: Prescription['tag'] = 'working',
): Prescription => ({
  id,
  exerciseId,
  sets,
  reps: { kind: 'fixed', n: reps },
  load: load === null ? { kind: 'open' } : { kind: 'weight', weight: lb(load) },
  tag,
});

const block: Block = {
  athleteId: 'a',
  name: 'Meso',
  type: 'strength',
  startDate: '2026-11-02',
  weeks: 3,
  daysPerWeek: 2,
  status: 'active',
  days: [
    {
      week: 1,
      day: 1,
      date: '2026-11-02',
      items: [
        rx('a', 'sq', 4, 1, null),
        rx('b', 'sq', 4, 3, 265, 'back-off'),
        rx('c', 'row', 2, 8, 110),
      ],
    },
    { week: 1, day: 2, date: '2026-11-04', items: [rx('d', 'psq', 4, 3, 240)] },
    {
      week: 2,
      day: 1,
      date: '2026-11-09',
      items: [rx('e', 'sq', 1, 1, 300, 'top'), rx('f', 'sq', 4, 3, 267.5, 'back-off')],
    },
    { week: 2, day: 2, date: '2026-11-11', items: [rx('g', 'psq', 4, 3, 242.5)] },
    {
      week: 3,
      day: 1,
      date: '2026-11-16',
      items: [rx('h', 'sq', 1, 1, 305, 'top'), rx('i', 'sq', 6, 2, 270, 'back-off')],
    },
    { week: 3, day: 2, date: '2026-11-18', items: [rx('j', 'psq', 6, 2, 245)] },
  ],
};

const set = (load: number, reps: number, tag: 'working' | 'top' | 'back-off', made = true) => ({
  load: lb(load),
  reps,
  tag,
  made,
});
const session = (
  id: string,
  date: string,
  week: number,
  day: number,
  entries: Session['entries'],
) => ({
  id,
  data: {
    athleteId: 'a',
    date,
    planned: { blockId: 'b1', week, day },
    type: 'normal' as const,
    entries,
    createdAt: `${date}T18:00:00.000Z`,
  },
});
const sessions = [
  session('s1', '2026-11-02', 1, 1, [
    {
      exerciseId: 'sq',
      prescriptionId: 'a',
      sets: [
        set(295, 1, 'working'),
        set(320, 1, 'working'),
        set(345, 1, 'working'),
        set(370, 1, 'top'),
      ],
    },
    {
      exerciseId: 'sq',
      prescriptionId: 'b',
      sets: [set(265, 3, 'back-off'), set(265, 3, 'back-off')],
    },
  ]),
  session('s2', '2026-11-09', 2, 1, [
    { exerciseId: 'sq', prescriptionId: 'e', sets: [set(300, 1, 'top')] },
    {
      exerciseId: 'sq',
      prescriptionId: 'f',
      sets: [
        set(267.5, 3, 'back-off'),
        set(267.5, 3, 'back-off'),
        set(267.5, 3, 'back-off'),
        set(267.5, 3, 'back-off'),
      ],
    },
  ]),
  session('s3', '2026-11-11', 2, 2, [
    { exerciseId: 'psq', prescriptionId: 'g', sets: [set(242.5, 3, 'working')] },
  ]),
];

describe('dayGrid', () => {
  it('lays the block out weeks across and days down, with each day’s main work and status', () => {
    const g = dayGrid('b1', block, sessions, exercises, 'lb', '2026-11-12');
    expect(g.weeks).toEqual([1, 2, 3]);
    expect(g.dayNumbers).toEqual([1, 2]);
    const w1d1 = g.cells.get('1-1');
    expect(w1d1).toMatchObject({
      date: '2026-11-02',
      status: 'done',
      sessionId: 's1',
      exercise: 'Squat',
      lines: ['4 singles, work up', '4 × 3 @ 265'],
      more: 1,
    });
    expect(g.cells.get('1-2')).toMatchObject({ status: 'missed', exercise: 'Paused Squat' });
    // The first unlogged day from today on is next; the ones after are planned.
    expect(g.cells.get('3-1')).toMatchObject({ status: 'next', lines: ['1 @ 305', '6 × 2 @ 270'] });
    expect(g.cells.get('3-2')?.status).toBe('planned');
  });
});

describe('liftRows', () => {
  it('reads each main lift across the weeks: what was done, else what is planned', () => {
    const rows = liftRows('b1', block, sessions, exercises, 'lb');
    const top = rows.find((r) => r.key === 'sq:top');
    expect(top).toMatchObject({ label: 'Squat', group: 'top' });
    expect(top?.cells).toEqual([
      { week: 1, load: 370, detail: 'ladder', planned: false, change: null },
      { week: 2, load: 300, detail: '', planned: false, change: null },
      { week: 3, load: 305, detail: '', planned: true, change: '+5' },
    ]);
    const back = rows.find((r) => r.key === 'sq:work');
    expect(back?.label).toBe('Squat back-off');
    expect(back?.cells.map((c) => [c.load, c.detail, c.planned, c.change])).toEqual([
      [265, '2 × 3', false, null],
      [267.5, '4 × 3', false, '+2.5'],
      [270, '6 × 2', true, '+2.5'],
    ]);
    // Accessories stay out; a variation gets its own row.
    expect(rows.map((r) => r.key)).toEqual(['sq:top', 'sq:work', 'psq:work']);
    // Logged but partly: the paused squat in week 1 was missed (no session), so it's the plan.
    expect(rows[2]?.cells[0]).toMatchObject({ load: 240, planned: true });
  });
});
