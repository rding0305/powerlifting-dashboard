import { describe, expect, it } from 'vitest';
import { accessoryRows, dayGrid, editGrid, liftRows } from './planViews.js';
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
        rx('b', 'sq', 4, 3, 180, 'back-off'),
        rx('c', 'row', 2, 8, 110),
      ],
    },
    { week: 1, day: 2, date: '2026-11-04', items: [rx('d', 'psq', 4, 3, 160)] },
    {
      week: 2,
      day: 1,
      date: '2026-11-09',
      items: [rx('e', 'sq', 1, 1, 190, 'top'), rx('f', 'sq', 4, 3, 182.5, 'back-off')],
    },
    { week: 2, day: 2, date: '2026-11-11', items: [rx('g', 'psq', 4, 3, 162.5)] },
    {
      week: 3,
      day: 1,
      date: '2026-11-16',
      items: [rx('h', 'sq', 1, 1, 195, 'top'), rx('i', 'sq', 6, 2, 185, 'back-off')],
    },
    { week: 3, day: 2, date: '2026-11-18', items: [rx('j', 'psq', 6, 2, 165)] },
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
        set(200, 1, 'working'),
        set(210, 1, 'working'),
        set(220, 1, 'working'),
        set(230, 1, 'top'),
      ],
    },
    {
      exerciseId: 'sq',
      prescriptionId: 'b',
      sets: [set(180, 3, 'back-off'), set(180, 3, 'back-off')],
    },
  ]),
  session('s2', '2026-11-09', 2, 1, [
    { exerciseId: 'sq', prescriptionId: 'e', sets: [set(190, 1, 'top')] },
    {
      exerciseId: 'sq',
      prescriptionId: 'f',
      sets: [
        set(182.5, 3, 'back-off'),
        set(182.5, 3, 'back-off'),
        set(182.5, 3, 'back-off'),
        set(182.5, 3, 'back-off'),
      ],
    },
  ]),
  session('s3', '2026-11-11', 2, 2, [
    { exerciseId: 'psq', prescriptionId: 'g', sets: [set(162.5, 3, 'working')] },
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
      lines: ['4 singles, work up', '4 × 3 @ 180'],
      more: 1,
    });
    expect(g.cells.get('1-2')).toMatchObject({ status: 'missed', exercise: 'Paused Squat' });
    // The first unlogged day from today on is next; the ones after are planned.
    expect(g.cells.get('3-1')).toMatchObject({ status: 'next', lines: ['1 @ 195', '6 × 2 @ 185'] });
    expect(g.cells.get('3-2')?.status).toBe('planned');
  });

  it('shows each set’s own reps, and AMRAP as max', () => {
    const first = block.days[0];
    if (!first) throw new Error('fixture');
    const [main] = first.items;
    if (!main) throw new Error('fixture');
    const perSet: Block = {
      ...block,
      days: [
        {
          ...first,
          items: [
            { ...main, sets: 2, reps: { kind: 'perSet', each: [9, 8] } },
            { ...main, id: 'amrap', reps: { kind: 'amrap' } },
          ],
        },
      ],
    };
    const g = dayGrid('b1', perSet, [], exercises, 'lb', '2026-11-01');
    expect(g.cells.get('1-1')?.lines[0]).toMatch(/^9, 8( @ \d+)?$/);
    expect(g.cells.get('1-1')?.lines[1]).toMatch(/ × max/);
  });

  it('shows each set’s own weight', () => {
    const first = block.days[0];
    if (!first) throw new Error('fixture');
    const [main] = first.items;
    if (!main) throw new Error('fixture');
    const ladder: Block = {
      ...block,
      days: [
        {
          ...first,
          items: [
            {
              ...main,
              sets: 3,
              reps: { kind: 'fixed', n: 1 },
              load: { kind: 'perSet', unit: 'lb', each: [410, 430, 450] },
            },
          ],
        },
      ],
    };
    const g = dayGrid('b1', ladder, [], exercises, 'lb', '2026-11-01');
    expect(g.cells.get('1-1')?.lines[0]).toBe('3 × 1 @ 410, 430, 450');
  });

  it('shows skipped days as skipped, and the next day after a skipped one as next up', () => {
    const skipped: Block = {
      ...block,
      days: block.days.map((d) =>
        (d.week === 1 && d.day === 2) || (d.week === 3 && d.day === 1)
          ? { ...d, skipped: { reason: 'schedule' } }
          : d,
      ),
    };
    const g = dayGrid('b1', skipped, sessions, exercises, 'lb', '2026-11-12');
    expect(g.cells.get('1-2')?.status).toBe('skipped');
    expect(g.cells.get('3-1')?.status).toBe('skipped');
    expect(g.cells.get('3-2')?.status).toBe('next');
  });
});

describe('liftRows', () => {
  it('reads each main lift across the weeks: what was done, else what is planned', () => {
    const rows = liftRows('b1', block, sessions, exercises, 'lb');
    const top = rows.find((r) => r.key === 'sq:top');
    expect(top).toMatchObject({ label: 'Squat', group: 'top' });
    expect(top?.cells).toEqual([
      { week: 1, load: 230, detail: 'ladder', planned: false, change: null },
      { week: 2, load: 190, detail: '', planned: false, change: null },
      { week: 3, load: 195, detail: '', planned: true, change: '+5' },
    ]);
    const back = rows.find((r) => r.key === 'sq:work');
    expect(back?.label).toBe('Squat back-off');
    expect(back?.cells.map((c) => [c.load, c.detail, c.planned, c.change])).toEqual([
      [180, '2 × 3', false, null],
      [182.5, '4 × 3', false, '+2.5'],
      [185, '6 × 2', true, '+2.5'],
    ]);
    // Accessories stay out; a variation gets its own row.
    expect(rows.map((r) => r.key)).toEqual(['sq:top', 'sq:work', 'psq:work']);
    // Logged but partly: the paused squat in week 1 was missed (no session), so it's the plan.
    expect(rows[2]?.cells[0]).toMatchObject({ load: 160, planned: true });
  });

  it('reads a swap as done once its plan line names that exercise', () => {
    // Week 2's paused squat saved as a swap (the plan was then fixed to the same exercise).
    const swapped = sessions.map((s) =>
      s.id === 's3'
        ? {
            ...s,
            data: {
              ...s.data,
              entries: [{ exerciseId: 'psq', replaces: 'g', sets: [set(162.5, 3, 'working')] }],
            },
          }
        : s,
    );
    const rows = liftRows('b1', block, swapped, exercises, 'lb');
    expect(rows.find((r) => r.key === 'psq:work')?.cells[1]).toMatchObject({
      load: 162.5,
      planned: false,
    });
  });
});

describe('accessoryRows', () => {
  const acc = new Map<string, Exercise>([
    ...exercises,
    ['curl', ex('Curl')],
    ['pull', ex('Pull-up')],
  ]);
  const accBlock: Block = {
    ...block,
    days: [
      { week: 1, day: 1, items: [rx('a1', 'row', 3, 10, 50), rx('a2', 'curl', 3, 12, null)] },
      { week: 1, day: 2, items: [rx('a3', 'row', 2, 8, 60)] },
      { week: 2, day: 1, items: [rx('b1', 'row', 3, 10, 55), rx('b2', 'curl', 3, 12, null)] },
      { week: 2, day: 2, items: [rx('b3', 'row', 2, 8, 65)] },
      {
        week: 3,
        day: 1,
        items: [
          rx('c0', 'sq', 3, 5, 200),
          rx('c1', 'row', 3, 10, 60),
          rx('c2', 'curl', 3, 12, null),
        ],
      },
    ],
  };
  const accSessions = [
    session('t1', '2026-11-02', 1, 1, [
      {
        exerciseId: 'row',
        prescriptionId: 'a1',
        sets: [set(50, 10, 'working'), set(55, 10, 'working'), set(60, 8, 'working')],
      },
      {
        exerciseId: 'curl',
        prescriptionId: 'a2',
        sets: [set(25, 12, 'working'), set(25, 12, 'working'), set(25, 10, 'working')],
      },
    ]),
    session('t2', '2026-11-04', 1, 2, []),
    session('t3', '2026-11-09', 2, 1, [
      {
        exerciseId: 'row',
        prescriptionId: 'b1',
        sets: [set(55, 10, 'working'), set(55, 10, 'working'), set(55, 10, 'working')],
      },
      {
        exerciseId: 'pull',
        replaces: 'b2',
        sets: [set(30, 10, 'working'), set(30, 10, 'working')],
      },
      // Added in Log: a new exercise, and a main lift (which stays out).
      { exerciseId: 'pull', sets: [{ load: null, reps: 8, tag: 'working', made: true }] },
      { exerciseId: 'sq', sets: [set(135, 5, 'working')] },
    ]),
  ];

  it('reads each day’s accessories across the weeks: every logged set, else the plan', () => {
    const rows = accessoryRows('b1', accBlock, accSessions, acc, 'lb');
    // Main lifts stay out; the same accessory on another day gets its own row.
    expect(rows.map((r) => [r.day, r.label])).toEqual([
      [1, 'DB Row'],
      [1, 'Curl'],
      [1, 'Pull-up'],
      [2, 'DB Row'],
    ]);
    expect(rows[2]?.cells).toEqual([
      {
        week: 2,
        lines: ['1 × 8 @ BW'],
        planned: false,
        missed: false,
        swappedFor: null,
        added: true,
      },
    ]);
    expect(rows[0]?.cells).toEqual([
      {
        week: 1,
        lines: ['1 × 10 @ 50', '1 × 10 @ 55', '1 × 8 @ 60'],
        planned: false,
        missed: false,
        swappedFor: null,
      },
      { week: 2, lines: ['3 × 10 @ 55'], planned: false, missed: false, swappedFor: null },
      { week: 3, lines: ['3 × 10 @ 60'], planned: true, missed: false, swappedFor: null },
    ]);
    // A swap shows what was done instead.
    expect(rows[1]?.cells[1]).toEqual({
      week: 2,
      lines: ['2 × 10 @ 30'],
      planned: false,
      missed: false,
      swappedFor: 'Pull-up',
    });
    expect(rows[1]?.cells[2]).toMatchObject({ lines: ['3 × 12'], planned: true });
    // Logged without it: the plan, marked missed. A week without the day has no cell.
    expect(rows[3]?.cells).toEqual([
      { week: 1, lines: ['2 × 8 @ 60'], planned: true, missed: true, swappedFor: null },
      { week: 2, lines: ['2 × 8 @ 65'], planned: true, missed: false, swappedFor: null },
    ]);
  });

  it('keeps an accessory load in the unit it was planned or logged in', () => {
    const kg = (value: number) => ({ value, unit: 'kg' as const });
    const kgBlock: Block = {
      ...block,
      days: [
        {
          week: 1,
          day: 1,
          items: [{ ...rx('k1', 'row', 2, 12, null), load: { kind: 'weight', weight: kg(63) } }],
        },
        {
          week: 2,
          day: 1,
          items: [{ ...rx('k2', 'row', 2, 12, null), load: { kind: 'weight', weight: kg(64) } }],
        },
      ],
    };
    const logged = [
      session('k', '2026-11-02', 1, 1, [
        {
          exerciseId: 'row',
          prescriptionId: 'k1',
          sets: [{ load: kg(63), reps: 12, tag: 'working', made: true }],
        },
      ]),
    ];
    expect(accessoryRows('b1', kgBlock, logged, acc, 'lb')[0]?.cells.map((c) => c.lines)).toEqual([
      ['1 × 12 @ 63 kg'],
      ['2 × 12 @ 64 kg'],
    ]);
  });

  it('fills a "not logged" line with the same exercise logged without its link', () => {
    const unlinked = accSessions.map((s) =>
      s.id === 't2'
        ? {
            ...s,
            data: { ...s.data, entries: [{ exerciseId: 'row', sets: [set(60, 9, 'working')] }] },
          }
        : s,
    );
    const rows = accessoryRows('b1', accBlock, unlinked, acc, 'lb');
    expect(rows.find((r) => r.key === '2:row')?.cells[0]).toMatchObject({
      lines: ['1 × 9 @ 60'],
      planned: false,
      added: true,
    });
  });
});

describe('editGrid', () => {
  const names = new Map([
    ['sq', 'Squat'],
    ['psq', 'Paused Squat'],
    ['row', 'DB Row'],
  ]);

  it('lines each day up by position, a column per week, with the change in top weight', () => {
    const [day1, day2] = editGrid(block, names, 'lb');
    expect(day1?.weeks.map((w) => [w.week, w.planned?.date])).toEqual([
      [1, '2026-11-02'],
      [2, '2026-11-09'],
      [3, '2026-11-16'],
    ]);
    expect(day1?.rows.map((r) => r.label)).toEqual(['Squat', 'Squat', 'DB Row']);
    expect(day1?.rows[0]?.cells.map((c) => [c.text, c.change])).toEqual([
      ['4 singles, work up', null],
      ['1 @ 190', null],
      ['1 @ 195', '+5'],
    ]);
    expect(day1?.rows[1]?.cells.map((c) => [c.text, c.change])).toEqual([
      ['4 × 3 @ 180', null],
      ['4 × 3 @ 182.5', '+2.5'],
      ['6 × 2 @ 185', '+2.5'],
    ]);
    expect(day1?.rows[2]?.cells.map((c) => c.item?.id ?? null)).toEqual(['c', null, null]);
    expect(day2?.rows[0]?.cells.map((c) => c.text)).toEqual([
      '4 × 3 @ 160',
      '4 × 3 @ 162.5',
      '6 × 2 @ 165',
    ]);
  });

  it('names a cell whose exercise differs from its row, and compares only the same exercise', () => {
    const swapped: Block = {
      ...block,
      days: block.days.map((d) =>
        d.week === 2 && d.day === 2 ? { ...d, items: [rx('g', 'row', 2, 8, 120)] } : d,
      ),
    };
    const day2 = editGrid(swapped, names, 'lb')[1];
    expect(day2?.rows[0]?.cells.map((c) => [c.other, c.change])).toEqual([
      [null, null],
      ['DB Row', null],
      [null, null],
    ]);
  });

  it('marks a week without that day', () => {
    const short: Block = {
      ...block,
      days: block.days.filter((d) => !(d.week === 3 && d.day === 2)),
    };
    expect(editGrid(short, names, 'lb')[1]?.weeks[2]).toEqual({ week: 3, planned: null });
  });
});

describe('a last warm-up, single and back-offs in the block views', () => {
  const single: Block = {
    ...block,
    weeks: 1,
    days: [
      {
        week: 1,
        day: 1,
        date: '2026-11-02',
        items: [
          rx('lwu', 'sq', 1, 1, 210, 'last-warm-up'),
          { ...rx('top', 'sq', 1, 1, null, 'top'), rpe: { min: 8, max: 8 } },
          {
            ...rx('bo', 'sq', 3, 4, null, 'back-off'),
            load: { kind: 'ofSingle', percent: 85, roundTo: 5 },
          },
        ],
      },
    ],
  };
  const cells = (b: Block, sessions: Parameters<typeof liftRows>[2]) =>
    liftRows('b1', b, sessions, exercises, 'lb').map((row) => [
      row.label,
      row.cells.map((c) => [c.load, c.detail]),
    ]);

  it('shows the RPE of a single to work up to, and the share of the single', () => {
    const text = editGrid(single, new Map([['sq', 'Squat']]), 'lb')[0]?.rows.map(
      (row) => row.cells[0]?.text,
    );
    expect(text).toEqual(['1 @ 210', '1 @ RPE 8', '3 × 4 @ 85% of the single']);
  });

  it('shows the single and the back-offs in Lifts, never the warm-up', () => {
    expect(cells(single, [])).toEqual([
      ['Squat', [[null, '']]],
      ['Squat back-off', [[null, '3 × 4, 85%']]],
    ]);
    const logged = session('s', '2026-11-02', 1, 1, [
      {
        exerciseId: 'sq',
        prescriptionId: 'lwu',
        sets: [{ load: lb(210), reps: 1, rpe: 7, tag: 'last-warm-up', made: true }],
      },
      {
        exerciseId: 'sq',
        prescriptionId: 'top',
        sets: [{ load: lb(225), reps: 1, rpe: 8, tag: 'top', made: true }],
      },
      {
        exerciseId: 'sq',
        prescriptionId: 'bo',
        sets: [set(190, 4, 'back-off'), set(190, 4, 'back-off'), set(190, 4, 'back-off')],
      },
    ]);
    // The same whether the warm-up was planned at a weight or left to choose that day.
    const open: Block = {
      ...single,
      days: single.days.map((d) => ({
        ...d,
        items: d.items.map((p) => (p.id === 'lwu' ? { ...p, load: { kind: 'open' } } : p)),
      })),
    };
    for (const b of [single, open]) {
      expect(cells(b, [logged])).toEqual([
        ['Squat', [[225, 'RPE 8']]],
        ['Squat back-off', [[190, '3 × 4']]],
      ]);
    }
  });
});
