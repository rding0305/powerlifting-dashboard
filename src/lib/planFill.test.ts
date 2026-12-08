import { describe, expect, it } from 'vitest';
import { copyWeek } from './planEdit.js';
import { fillLine, fillPreview, type FillPlan } from './planFill.js';
import { blockSchema, type Block, type PlannedDay, type Prescription } from './schemas.js';

let n = 0;
const newId = () => `new${String(++n)}`;

const rx = (id: string, exerciseId: string, sets: number, reps: number, lb: number | null) =>
  ({
    id,
    exerciseId,
    sets,
    reps: { kind: 'fixed', n: reps },
    load: lb === null ? { kind: 'open' } : { kind: 'weight', weight: { value: lb, unit: 'lb' } },
    tag: 'working',
  }) satisfies Prescription;

/** Week w, day 1: squat, a bench single, then bench back-offs; week 4 has no day 1. */
function day1(w: number, items?: Prescription[]): PlannedDay {
  return {
    week: w,
    day: 1,
    date: `2027-01-${String(w * 4).padStart(2, '0')}`,
    items: items ?? [
      rx(`sq${String(w)}`, 'squat', 3, 4, 300),
      rx(`bs${String(w)}`, 'bench', 1, 1, 225),
      rx(`bb${String(w)}`, 'bench', 3, 2, 205),
    ],
  };
}

const block: Block = {
  athleteId: 'a',
  name: 'Q1',
  type: 'strength',
  startDate: '2027-01-04',
  weeks: 6,
  daysPerWeek: 1,
  status: 'draft',
  days: [
    day1(1),
    day1(2),
    // Week 3 is missing the bench single.
    day1(3, [rx('sq3', 'squat', 3, 4, 300), rx('bb3', 'bench', 3, 2, 205)]),
    day1(5),
    day1(6),
  ],
};

const plan = (over: Partial<FillPlan> = {}): FillPlan => ({
  week: 1,
  day: 1,
  prescriptionId: 'bb1',
  through: 6,
  phases: [
    { from: 1, sets: 3, reps: 4 },
    { from: 5, sets: 4, reps: 3 },
  ],
  load: { start: 190, step: 2.5 },
  actions: {},
  ...over,
});

const none = () => false;
const line = (b: Block, week: number, index: number) =>
  b.days.find((d) => d.week === week && d.day === 1)?.items[index];

describe('fillPreview', () => {
  it('steps the load each week, follows the phases and steps past weeks without that day', () => {
    const rows = fillPreview(block, plan(), none);
    expect(rows.map((r) => [r.week, r.status, r.sets, r.reps, r.load])).toEqual([
      [1, 'start', 3, 4, 190],
      [2, 'fill', 3, 4, 192.5],
      [3, 'fill', 3, 4, 195],
      [4, 'noDay', null, null, null],
      [5, 'fill', 4, 3, 200],
      [6, 'fill', 4, 3, 202.5],
    ]);
  });

  it('holds the load in a held week and leaves a left week alone without stepping', () => {
    const rows = fillPreview(block, plan({ actions: { 2: 'hold', 3: 'leave' } }), none);
    expect(rows.map((r) => [r.week, r.status, r.load])).toEqual([
      [1, 'start', 190],
      [2, 'fill', 190],
      [3, 'leave', null],
      [4, 'noDay', null],
      [5, 'fill', 195],
      [6, 'fill', 197.5],
    ]);
  });

  it('locks logged weeks and stops at the through week', () => {
    const rows = fillPreview(block, plan({ through: 3 }), (w) => w === 2);
    expect(rows.map((r) => [r.week, r.status, r.load])).toEqual([
      [1, 'start', 190],
      [2, 'logged', null],
      [3, 'fill', 195],
    ]);
  });

  it('fills sets and reps only when the line has no single weight', () => {
    const open: Block = {
      ...block,
      days: block.days.map((d) => ({
        ...d,
        items: d.items.map((p) =>
          p.exerciseId === 'squat' ? { ...p, load: { kind: 'open' } } : p,
        ),
      })),
    };
    const rows = fillPreview(open, plan({ prescriptionId: 'sq1', load: null, through: 2 }), none);
    expect(rows.map((r) => [r.week, r.sets, r.reps, r.load])).toEqual([
      [1, 3, 4, null],
      [2, 3, 4, null],
    ]);
  });
});

describe('fillLine', () => {
  it('sets the matching line in each week and keeps its id and other lines', () => {
    const next = fillLine(block, plan(), none, newId);
    expect(line(next, 2, 2)).toEqual({
      ...rx('bb2', 'bench', 3, 4, 192.5),
    });
    expect(line(next, 5, 2)).toEqual(rx('bb5', 'bench', 4, 3, 200));
    expect(line(next, 2, 0)).toEqual(rx('sq2', 'squat', 3, 4, 300));
    expect(line(next, 2, 1)).toEqual(rx('bs2', 'bench', 1, 1, 225));
    expect(blockSchema.safeParse(next).success).toBe(true);
  });

  it('matches the same occurrence of the exercise, so the single and back-offs stay apart', () => {
    const next = fillLine(
      block,
      plan({
        prescriptionId: 'bs1',
        phases: [{ from: 1, sets: 1, reps: 1 }],
        load: { start: 225, step: 5 },
      }),
      none,
      newId,
    );
    expect(line(next, 2, 1)).toEqual(rx('bs2', 'bench', 1, 1, 230));
    expect(line(next, 2, 2)).toEqual(rx('bb2', 'bench', 3, 2, 205));
  });

  it('adds the line to a week missing it, where it sits in the source week', () => {
    const next = fillLine(
      block,
      plan({
        prescriptionId: 'bs1',
        phases: [{ from: 1, sets: 1, reps: 1 }],
        load: { start: 225, step: 0 },
      }),
      none,
      newId,
    );
    const week3 = next.days.find((d) => d.week === 3)?.items ?? [];
    expect(
      week3.map((p) => [p.exerciseId, p.sets, p.reps.kind === 'fixed' ? p.reps.n : 0]),
    ).toEqual([
      ['squat', 3, 4],
      ['bench', 1, 1],
      ['bench', 3, 2],
    ]);
    expect(week3[1]?.id).toMatch(/^new/);
  });

  it('puts an added line before the next exercise the source day has after it', () => {
    const friday: Block = {
      ...block,
      weeks: 2,
      days: [
        day1(1, [
          rx('a1', 'squat', 4, 3, 245),
          rx('s1', 'bench', 1, 1, 235),
          rx('t1', 'tempo', 4, 3, 177.5),
          rx('f1', 'fly', 2, 10, null),
        ]),
        day1(2, [
          rx('a2', 'squat', 4, 3, 247.5),
          rx('t2', 'tempo', 4, 3, 180),
          rx('f2', 'fly', 2, 10, null),
        ]),
      ],
    };
    const next = fillLine(
      friday,
      plan({
        prescriptionId: 's1',
        through: 2,
        phases: [{ from: 1, sets: 1, reps: 1 }],
        load: { start: 235, step: 0 },
      }),
      none,
      newId,
    );
    expect(next.days.find((d) => d.week === 2)?.items.map((p) => p.exerciseId)).toEqual([
      'squat',
      'bench',
      'tempo',
      'fly',
    ]);
  });

  it('leaves logged and left weeks exactly as they were', () => {
    const next = fillLine(block, plan({ actions: { 3: 'leave' } }), (w) => w === 2, newId);
    expect(next.days.find((d) => d.week === 2)).toBe(block.days.find((d) => d.week === 2));
    expect(next.days.find((d) => d.week === 3)).toBe(block.days.find((d) => d.week === 3));
  });

  it('keeps per-set loads valid when the set count changes and the load is not filled', () => {
    const perSet: Block = {
      ...block,
      days: [
        day1(1, [
          {
            ...rx('w1', 'deadlift', 3, 1, null),
            load: { kind: 'perSet', unit: 'lb', each: [400, 420, 440] },
          },
        ]),
        day1(2, [
          {
            ...rx('w2', 'deadlift', 3, 1, null),
            load: { kind: 'perSet', unit: 'lb', each: [405, 425, 445] },
          },
        ]),
      ],
    };
    const next = fillLine(
      perSet,
      plan({
        prescriptionId: 'w1',
        through: 2,
        phases: [{ from: 1, sets: 4, reps: 1 }],
        load: null,
      }),
      none,
      newId,
    );
    expect(line(next, 2, 0)?.load).toEqual({
      kind: 'perSet',
      unit: 'lb',
      each: [405, 425, 445, 445],
    });
    expect(blockSchema.safeParse(next).success).toBe(true);
  });
});

describe('copyWeek with a scope', () => {
  it('steps only the lines picked and copies the rest unchanged with fresh ids', () => {
    const next = copyWeek(
      block,
      1,
      2,
      { load: { value: 5, unit: 'lb' }, reps: 1 },
      newId,
      (p) => p.exerciseId === 'squat',
    );
    const week2 = next.days.find((d) => d.week === 2)?.items ?? [];
    expect(
      week2.map((p) => [
        p.exerciseId,
        p.reps.kind === 'fixed' ? p.reps.n : 0,
        p.load.kind === 'weight' ? p.load.weight.value : 0,
      ]),
    ).toEqual([
      ['squat', 5, 305],
      ['bench', 1, 225],
      ['bench', 2, 205],
    ]);
    expect(week2.every((p) => p.id.startsWith('new'))).toBe(true);
  });
});
