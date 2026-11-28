import { describe, expect, it } from 'vitest';
import { applyChange, describeChange, undoChange, type ChangeContext } from './reportChanges.js';
import { reportChangeSchema, type ReportChange } from './reports.js';
import { block, exercises } from './reportFixture.test-data.js';

let n = 0;
const ctx: ChangeContext = {
  exercises: new Map(exercises.map((e) => [e.id, e.data])),
  newId: () => `new${String((n += 1))}`,
  unit: 'lb',
};
const change = (c: Record<string, unknown>): ReportChange =>
  reportChangeSchema.parse({ id: 'c1', why: 'Because.', blockId: 'b1', ...c });

const ok = (r: ReturnType<typeof applyChange>) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe('applyChange', () => {
  it('edits fields of one prescription and leaves the rest', () => {
    const r = ok(
      applyChange(block, change({ op: 'edit', prescriptionId: 'p41', sets: 4, rpe: null }), ctx),
    );
    const item = r.block.days.find((d) => d.week === 4 && d.day === 1)?.items[0];
    expect(item).toMatchObject({ id: 'p41', sets: 4, reps: { kind: 'fixed', n: 2 } });
    expect(item?.rpe).toBeUndefined();
    expect(r.before).toMatchObject({ kind: 'day', week: 4, day: 1 });
  });

  it('sets the count from reps per set, and refuses a count that no longer matches them', () => {
    const r = ok(
      applyChange(
        block,
        change({ op: 'edit', prescriptionId: 'p41', reps: { kind: 'perSet', each: [3, 2] } }),
        ctx,
      ),
    );
    const item = r.block.days.find((d) => d.week === 4 && d.day === 1)?.items[0];
    expect(item).toMatchObject({ sets: 2, reps: { kind: 'perSet', each: [3, 2] } });
    expect(
      applyChange(r.block, change({ op: 'edit', prescriptionId: 'p41', sets: 4 }), ctx),
    ).toEqual({ ok: false, error: 'That change would make the planned day invalid.' });
  });

  it('swaps the exercise by name or alias, and refuses unknown names', () => {
    const r = ok(
      applyChange(
        block,
        change({ op: 'swap', prescriptionId: 'p42', exercise: 'paused squat' }),
        ctx,
      ),
    );
    expect(r.block.days.find((d) => d.week === 4 && d.day === 2)?.items[0]?.exerciseId).toBe('psq');
    const bad = applyChange(
      block,
      change({ op: 'swap', prescriptionId: 'p42', exercise: 'Belt squat' }),
      ctx,
    );
    expect(bad).toEqual({ ok: false, error: '“Belt squat” isn’t in the exercise library.' });
  });

  it('adds a top single after a prescription, and removes one', () => {
    const add = change({
      op: 'add',
      week: 4,
      day: 1,
      exercise: 'Squat',
      sets: 1,
      reps: { kind: 'fixed', n: 1 },
      load: { kind: 'open' },
      rpe: { min: 8, max: 8 },
      tag: 'top',
      after: 'p41',
    });
    const r = ok(applyChange(block, add, ctx));
    const items = r.block.days.find((d) => d.week === 4 && d.day === 1)?.items ?? [];
    expect(items.map((p) => p.tag)).toEqual(['working', 'top']);
    const gone = ok(applyChange(block, change({ op: 'remove', prescriptionId: 'p41' }), ctx));
    expect(gone.block.days.find((d) => d.week === 4 && d.day === 1)?.items).toEqual([]);
  });

  it('refuses days outside the block and settings that would strand planned days', () => {
    const add = change({
      op: 'add',
      week: 5,
      day: 1,
      exercise: 'Squat',
      sets: 1,
      reps: { kind: 'fixed', n: 1 },
      load: { kind: 'open' },
    });
    expect(applyChange(block, add, ctx)).toMatchObject({ ok: false });
    expect(applyChange(block, change({ op: 'settings', weeks: 3 }), ctx)).toMatchObject({
      ok: false,
      error: 'Those settings would leave planned days outside the block.',
    });
    const s = ok(applyChange(block, change({ op: 'settings', weeks: 5, goal: 'Squat 405' }), ctx));
    expect(s.block).toMatchObject({ weeks: 5, goal: 'Squat 405' });
  });
});

describe('undoChange', () => {
  it('restores the day as it was', () => {
    const r = ok(applyChange(block, change({ op: 'edit', prescriptionId: 'p41', sets: 6 }), ctx));
    const back = undoChange(r.block, r);
    expect(back).toEqual({ ok: true, block });
  });

  it('removes a day that Apply created, and restores settings', () => {
    const add = change({
      op: 'add',
      week: 2,
      day: 2,
      exercise: 'Curl',
      sets: 3,
      reps: { kind: 'range', min: 10, max: 15 },
      load: { kind: 'open' },
    });
    const noDay = { ...block, days: block.days.filter((d) => !(d.week === 2 && d.day === 2)) };
    const r = ok(applyChange(noDay, add, ctx));
    expect(r.before).toMatchObject({ value: null });
    expect(undoChange(r.block, r)).toEqual({ ok: true, block: noDay });
    const s = ok(applyChange(block, change({ op: 'settings', name: 'Renamed', goal: 'Go' }), ctx));
    expect(undoChange(s.block, s)).toEqual({ ok: true, block });
  });

  it('refuses when the day changed since', () => {
    const r = ok(applyChange(block, change({ op: 'edit', prescriptionId: 'p41', sets: 6 }), ctx));
    const later = ok(
      applyChange(r.block, change({ op: 'edit', prescriptionId: 'p41', sets: 7 }), ctx),
    );
    expect(undoChange(later.block, r)).toMatchObject({ ok: false });
  });
});

describe('describeChange', () => {
  it('says where, before and after', () => {
    expect(
      describeChange(block, change({ op: 'edit', prescriptionId: 'p41', sets: 4 }), ctx),
    ).toEqual({
      where: 'Mesocycle 3, week 4 day 1 (2026-11-23)',
      before: 'Squat 3 × 2 @ 320 lb · RPE 5–6',
      after: 'Squat 4 × 2 @ 320 lb · RPE 5–6',
    });
    expect(describeChange(block, change({ op: 'remove', prescriptionId: 'p41' }), ctx)?.after).toBe(
      'Removed',
    );
    expect(describeChange(block, change({ op: 'remove', prescriptionId: 'gone' }), ctx)).toBeNull();
  });
});
