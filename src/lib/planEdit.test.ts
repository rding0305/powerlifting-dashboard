import { describe, expect, it } from 'vitest';
import {
  addDay,
  blockEnd,
  copyWeek,
  moveDay,
  nextBlockFrom,
  progress,
  removeDay,
  removeWeek,
  skipDay,
} from './planEdit.js';
import type { Block, Prescription } from './schemas.js';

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
  it('adds a day after the week’s last day and grows days per week', () => {
    const b = addDay(block, 2);
    expect(b.days.filter((d) => d.week === 2).map((d) => [d.day, d.date])).toEqual([
      [1, '2026-11-30'],
      [2, '2026-12-01'],
    ]);
    const c = addDay(addDay(b, 2), 2);
    expect(c.daysPerWeek).toBe(4);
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
