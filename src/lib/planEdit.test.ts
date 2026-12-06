import { describe, expect, it } from 'vitest';
import {
  addDay,
  blockEnd,
  copyWeek,
  moveDay,
  moveDayWork,
  nextBlockFrom,
  progress,
  removeDay,
  removeWeek,
  repeatWeek,
  skipDay,
  swapExercise,
  swapTargets,
} from './planEdit.js';
import { prescriptionSchema, type Block, type Prescription } from './schemas.js';

let n = 0;
const newId = () => `id${String(++n)}`;

const rx = (over: Partial<Prescription> = {}): Prescription => ({
  id: 'p1',
  exerciseId: 'sq',
  sets: 3,
  reps: { kind: 'fixed', n: 4 },
  load: { kind: 'weight', weight: { value: 270, unit: 'lb' } },
  tag: 'working',
  ...over,
});

const block: Block = {
  athleteId: 'a',
  name: 'Mesocycle 5',
  type: 'strength',
  startDate: '2026-11-23',
  weeks: 2,
  daysPerWeek: 2,
  status: 'active',
  days: [
    { week: 1, day: 1, date: '2026-11-23', items: [rx()] },
    {
      week: 1,
      day: 2,
      date: '2026-11-25',
      items: [rx({ id: 'p2', reps: { kind: 'range', min: 8, max: 12 }, load: { kind: 'open' } })],
    },
    { week: 2, day: 1, date: '2026-11-30', items: [] },
  ],
};

describe('progress', () => {
  it('adds load in the prescription’s own unit and reps to fixed sets, with a new id', () => {
    const p = progress(rx(), { load: { value: 2.5, unit: 'kg' }, reps: 1 }, newId);
    expect(p.load).toEqual({ kind: 'weight', weight: { value: 275.5, unit: 'lb' } });
    expect(p.reps).toEqual({ kind: 'fixed', n: 5 });
    expect(p.id).not.toBe('p1');
  });

  it('moves both ends of a range and leaves AMRAP and open loads alone', () => {
    const p = progress(
      rx({ reps: { kind: 'range', min: 8, max: 12 }, load: { kind: 'open' } }),
      { load: { value: 5, unit: 'lb' }, reps: 1 },
      newId,
    );
    expect(p.reps).toEqual({ kind: 'range', min: 9, max: 13 });
    expect(p.load).toEqual({ kind: 'open' });
    expect(progress(rx({ reps: { kind: 'amrap' } }), { load: null, reps: 2 }, newId).reps).toEqual({
      kind: 'amrap',
    });
  });
});

describe('progress per set', () => {
  it('adds the rep step to every set’s own reps, never below 1', () => {
    const p = progress(
      rx({ sets: 2, reps: { kind: 'perSet', each: [9, 1] } }),
      { load: null, reps: -1 },
      newId,
    );
    expect(p.reps).toEqual({ kind: 'perSet', each: [8, 1] });
  });

  it('adds the load step to every set’s own weight, in that list’s unit', () => {
    const p = progress(
      rx({ sets: 2, load: { kind: 'perSet', unit: 'lb', each: [410, 450] } }),
      { load: { value: 5, unit: 'lb' }, reps: 0 },
      newId,
    );
    expect(p.load).toEqual({ kind: 'perSet', unit: 'lb', each: [415, 455] });
  });

  it('needs one weight for each set', () => {
    const base = { id: 'p', exerciseId: 'e', reps: { kind: 'fixed', n: 1 }, tag: 'top' };
    const load = { kind: 'perSet', unit: 'lb', each: [410, 430] };
    expect(prescriptionSchema.safeParse({ ...base, sets: 2, load }).success).toBe(true);
    expect(prescriptionSchema.safeParse({ ...base, sets: 3, load }).success).toBe(false);
  });
});

describe('copyWeek', () => {
  it('replaces the target week with the source moved on, dates a week later per week', () => {
    const b = copyWeek(block, 1, 2, { load: { value: 5, unit: 'lb' }, reps: 0 }, newId);
    const week2 = b.days.filter((d) => d.week === 2);
    expect(week2.map((d) => d.date)).toEqual(['2026-11-30', '2026-12-02']);
    expect(week2[0]?.items[0]?.load).toEqual({
      kind: 'weight',
      weight: { value: 275, unit: 'lb' },
    });
    // Week 1 is untouched.
    expect(b.days.filter((d) => d.week === 1)).toEqual(block.days.filter((d) => d.week === 1));
  });

  it('grows the block when copying past its last week', () => {
    const b = copyWeek(block, 1, 4, { load: null, reps: 0 }, newId);
    expect(b.weeks).toBe(4);
    expect(b.days.filter((d) => d.week === 4).map((d) => d.date)).toEqual([
      '2026-12-14',
      '2026-12-16',
    ]);
  });
});

describe('next block', () => {
  it('ends the day after the last planned date', () => {
    expect(blockEnd(block)).toBe('2026-12-01');
  });

  it('copies the days to a new start as a draft with fresh prescription ids', () => {
    const b = nextBlockFrom(block, 'Mesocycle 6', '2026-12-07', newId);
    expect(b).toMatchObject({
      name: 'Mesocycle 6',
      status: 'draft',
      startDate: '2026-12-07',
      weeks: 2,
    });
    expect(b.days.map((d) => d.date)).toEqual(['2026-12-07', '2026-12-09', '2026-12-14']);
    expect(b.days[0]?.items[0]?.id).not.toBe('p1');
  });
});

describe('days', () => {
  it('adds a day after the week’s last day, a week after the same day, and grows days per week', () => {
    const b = addDay(block, 2);
    expect(b.days.filter((d) => d.week === 2).map((d) => [d.day, d.date])).toEqual([
      [1, '2026-11-30'],
      [2, '2026-12-02'],
    ]);
    const c = addDay(b, 2);
    expect(c.days.find((d) => d.week === 2 && d.day === 3)?.date).toBe('2026-12-03');
    expect(addDay(c, 2).daysPerWeek).toBe(4);
  });

  it('adds a chosen day number, dated from the week after when the week before has none', () => {
    const b = addDay(block, 2, 2);
    expect(b.days.find((d) => d.week === 2 && d.day === 2)?.date).toBe('2026-12-02');
    const w3 = addDay({ ...block, weeks: 3 }, 3, 2);
    expect(w3.days.find((d) => d.week === 3 && d.day === 2)?.date).toBe('2026-12-07');
    const empty: Block = { ...block, days: [{ week: 2, day: 1, date: '2026-12-03', items: [] }] };
    expect(addDay(empty, 1, 1).days[0]).toEqual({ week: 1, day: 1, date: '2026-11-26', items: [] });
    expect(addDay(block, 1, 1)).toBe(block);
  });

  it('removes a day without renumbering the rest', () => {
    const b = removeDay(block, 1, 1);
    expect(b.days.map((d) => [d.week, d.day])).toEqual([
      [1, 2],
      [2, 1],
    ]);
  });
});

describe('removing a week', () => {
  const three: Block = {
    ...block,
    weeks: 3,
    days: [
      ...block.days,
      { week: 3, day: 1, date: '2026-12-07', items: [rx({ id: 'p3' })] },
      { week: 3, day: 2, items: [] },
    ],
  };

  it('drops the week’s days and moves later weeks up one, dated a week earlier', () => {
    const b = removeWeek(three, 2);
    expect(b.weeks).toBe(2);
    expect(b.days.map((d) => [d.week, d.day, d.date])).toEqual([
      [1, 1, '2026-11-23'],
      [1, 2, '2026-11-25'],
      [2, 1, '2026-11-30'],
      [2, 2, undefined],
    ]);
    expect(b.days[2]?.items).toBe(three.days[3]?.items);
    // Earlier weeks are the same objects, untouched.
    expect(b.days[0]).toBe(three.days[0]);
  });

  it('removes the last week without touching the others', () => {
    const b = removeWeek(three, 3);
    expect(b.weeks).toBe(2);
    expect(b.days).toEqual(block.days);
  });

  it('never removes a block’s only week', () => {
    const one: Block = { ...block, weeks: 1, days: block.days.filter((d) => d.week === 1) };
    expect(removeWeek(one, 1)).toBe(one);
  });
});

describe('moving a day', () => {
  it('gives one day a new date, takes a skip off it, and leaves the other days alone', () => {
    const skipped = skipDay(block, 1, 2, { reason: 'schedule' });
    const b = moveDay(skipped, 1, 2, '2026-12-01');
    const moved = b.days.find((d) => d.week === 1 && d.day === 2);
    expect(moved?.date).toBe('2026-12-01');
    expect(moved).not.toHaveProperty('skipped');
    expect(moved?.items).toBe(block.days[1]?.items);
    expect(b.days.filter((d) => d.week !== 1 || d.day !== 2)).toEqual(
      block.days.filter((d) => d.week !== 1 || d.day !== 2),
    );
  });
});

describe('skipping a day', () => {
  it('marks one day skipped with its reason and takes the skip off again', () => {
    const b = skipDay(block, 1, 2, { reason: 'travel', note: 'Away for work' });
    expect(b.days.find((d) => d.week === 1 && d.day === 2)?.skipped).toEqual({
      reason: 'travel',
      note: 'Away for work',
    });
    expect(b.days.filter((d) => d.skipped)).toHaveLength(1);
    const undone = skipDay(b, 1, 2, null);
    expect(undone.days.find((d) => d.week === 1 && d.day === 2)).not.toHaveProperty('skipped');
    expect(undone.days[1]?.items).toBe(block.days[1]?.items);
  });

  it('never carries a skip into a copied week or the next block', () => {
    const b = skipDay(block, 1, 1, { reason: 'sick' });
    const copied = copyWeek(b, 1, 2, { load: null, reps: 0 }, newId);
    expect(copied.days.filter((d) => d.week === 2).some((d) => d.skipped)).toBe(false);
    const next = nextBlockFrom(b, 'Mesocycle 6', '2026-12-14', newId);
    expect(next.days.some((d) => d.skipped)).toBe(false);
  });
});

describe('swapping an exercise in the plan', () => {
  const d = (week: number, items: Prescription[]) => ({ week, day: 3, items });
  const plan: Block = {
    ...block,
    weeks: 4,
    days: [
      d(1, [rx({ id: 'w1', exerciseId: 'ext' })]),
      d(2, [rx({ id: 'w2', exerciseId: 'ext' })]),
      d(3, [rx({ id: 'w3', exerciseId: 'ext' }), rx({ id: 'w3b', exerciseId: 'sq' })]),
      d(4, [rx({ id: 'w4', exerciseId: 'ext' })]),
      { week: 3, day: 1, items: [rx({ id: 'other', exerciseId: 'ext' })] },
    ],
  };
  const none = () => false;

  it('changes only that line for this day', () => {
    const t = swapTargets(plan, 2, 3, 'w2', 'day', none);
    expect(t).toEqual([{ week: 2, day: 3, prescriptionId: 'w2' }]);
    const b = swapExercise(plan, t, 'push');
    const ex = (id: string) => b.days.flatMap((x) => x.items).find((p) => p.id === id)?.exerciseId;
    expect([ex('w1'), ex('w2'), ex('w3'), ex('w4'), ex('other')]).toEqual([
      'ext',
      'push',
      'ext',
      'ext',
      'ext',
    ]);
    expect(b.days.flatMap((x) => x.items).find((p) => p.id === 'w2')).toMatchObject({
      sets: 3,
      reps: { kind: 'fixed', n: 4 },
    });
  });

  it('from now on: the same exercise on the same day number in later weeks, not logged days', () => {
    const t = swapTargets(plan, 2, 3, 'w2', 'later', (week) => week === 4);
    expect(t.map((x) => x.prescriptionId)).toEqual(['w2', 'w3']);
    const b = swapExercise(plan, t, 'push');
    const items = b.days.flatMap((x) => x.items);
    expect(items.find((p) => p.id === 'w3b')?.exerciseId).toBe('sq');
    expect(items.find((p) => p.id === 'other')?.exerciseId).toBe('ext');
  });

  it('finds nothing for a line that is no longer in the plan', () => {
    expect(swapTargets(plan, 2, 3, 'gone', 'later', none)).toEqual([]);
  });
});

describe('repeating a week', () => {
  const three: Block = {
    ...block,
    weeks: 3,
    days: [
      { week: 1, day: 1, date: '2026-11-23', items: [rx()], skipped: { reason: 'sick' } },
      ...block.days.slice(1),
      { week: 3, day: 1, date: '2026-12-07', items: [rx({ id: 'p3' })] },
      { week: 3, day: 2, items: [] },
    ],
  };

  it('puts a copy of the week right after it and moves later weeks back one, a week later', () => {
    const b = repeatWeek(three, 1, newId);
    expect(b.weeks).toBe(4);
    expect(b.days.map((d) => [d.week, d.day, d.date])).toEqual([
      [1, 1, '2026-11-23'],
      [1, 2, '2026-11-25'],
      [2, 1, '2026-11-30'],
      [2, 2, '2026-12-02'],
      [3, 1, '2026-12-07'],
      [4, 1, '2026-12-14'],
      [4, 2, undefined],
    ]);
    // The copy has the same loads and reps, fresh ids, and no skip.
    const copy = b.days[2];
    const withoutId = (p: Prescription) => ({ ...p, id: '' });
    expect(copy?.items.map(withoutId)).toEqual([withoutId(rx())]);
    expect(copy?.items[0]?.id).not.toBe('p1');
    expect(copy?.skipped).toBeUndefined();
    // The repeated week itself is the same objects, untouched.
    expect(b.days[0]).toBe(three.days[0]);
    expect(b.days[5]?.items).toBe(three.days[3]?.items);
  });

  it('repeats the last week at the end', () => {
    const b = repeatWeek(three, 3, newId);
    expect(b.weeks).toBe(4);
    expect(b.days.slice(-2).map((d) => [d.week, d.day, d.date])).toEqual([
      [4, 1, '2026-12-14'],
      [4, 2, undefined],
    ]);
  });

  it('never grows a block past 20 weeks', () => {
    const full: Block = { ...block, weeks: 20 };
    expect(repeatWeek(full, 1, newId)).toBe(full);
  });
});

describe('reordering days', () => {
  it('trades a day’s exercises with the next or previous day, keeping dates and numbers', () => {
    const down = moveDayWork(block, 1, 1, 1);
    expect(down.days.map((d) => [d.week, d.day, d.date, d.items[0]?.id])).toEqual([
      [1, 1, '2026-11-23', 'p2'],
      [1, 2, '2026-11-25', 'p1'],
      [2, 1, '2026-11-30', undefined],
    ]);
    expect(moveDayWork(down, 1, 2, -1).days).toEqual(block.days);
    // Not past the week's first or last day.
    expect(moveDayWork(block, 1, 1, -1)).toBe(block);
    expect(moveDayWork(block, 1, 2, 1)).toBe(block);
  });
});
