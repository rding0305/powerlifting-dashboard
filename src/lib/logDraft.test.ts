import { describe, expect, it } from 'vitest';
import {
  draftFromPlan,
  entryGroups,
  followSingle,
  singleFor,
  draftFromSession,
  draftStorageKey,
  leftoverAction,
  newEntry,
  nextSet,
  removeEntry,
  restoreEntry,
  phoneCopy,
  sessionForPlanned,
  swapEntry,
  moveEntry,
  toSession,
  withPlan,
  withUnit,
  type DraftEntry,
} from './logDraft.js';
import { sessionEntrySchema, sessionSchema, type Block, type Session } from './schemas.js';
import type { PlannedRef } from './today.js';

/** The value, or a thrown error naming the setup mistake (no non-null assertions). */
function must<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error('test setup: missing value');
  return value;
}

const block: Block = {
  athleteId: 'a',
  name: 'Meso',
  type: 'strength',
  startDate: '2026-11-23',
  weeks: 1,
  daysPerWeek: 1,
  status: 'active',
  days: [
    {
      week: 1,
      day: 1,
      date: '2026-11-26',
      items: [
        {
          id: 'rx1',
          exerciseId: 'sq',
          sets: 3,
          reps: { kind: 'fixed', n: 4 },
          load: { kind: 'weight', weight: { value: 120, unit: 'kg' } },
          tag: 'back-off',
        },
        {
          id: 'rx2',
          exerciseId: 'pu',
          sets: 2,
          reps: { kind: 'range', min: 8, max: 12 },
          load: { kind: 'open' },
          tag: 'working',
        },
      ],
    },
  ],
};
const ref: PlannedRef = { blockId: 'b1', block, day: must(block.days[0]) };

describe('draftFromPlan', () => {
  it('prefills every planned set in the unit the plan was written in', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    expect(d.planned).toEqual({ blockId: 'b1', week: 1, day: 1 });
    expect(d.entries[0]?.sets).toHaveLength(3);
    expect(d.entries[0]?.sets[0]).toMatchObject({
      load: 120,
      unit: 'kg',
      reps: 4,
      done: false,
      tag: 'back-off',
    });
    expect(d.entries[1]?.sets[0]).toMatchObject({ load: null, reps: 8 });
  });

  it('prefills each set with its own planned reps', () => {
    const day = must(block.days[0]);
    const perSet: PlannedRef = {
      ...ref,
      day: {
        ...day,
        items: [{ ...must(day.items[0]), sets: 2, reps: { kind: 'perSet', each: [9, 8] } }],
      },
    };
    const d = draftFromPlan('a', '2026-11-26', perSet, 'lb');
    expect(d.entries[0]?.sets.map((s) => s.reps)).toEqual([9, 8]);
  });

  it('prefills each set with its own planned weight, in the plan’s unit', () => {
    const day = must(block.days[0]);
    const perSet: PlannedRef = {
      ...ref,
      day: {
        ...day,
        items: [
          {
            ...must(day.items[0]),
            sets: 3,
            reps: { kind: 'fixed', n: 1 },
            load: { kind: 'perSet', unit: 'kg', each: [180, 190, 200] },
          },
        ],
      },
    };
    const d = draftFromPlan('a', '2026-11-26', perSet, 'lb');
    expect(d.entries[0]?.sets.map((s) => [s.load, s.unit])).toEqual([
      [180, 'kg'],
      [190, 'kg'],
      [200, 'kg'],
    ]);
  });

  it('starts a line planned as steps from last time from last time’s weight', () => {
    const line = (id: string, steps: number) => ({
      id,
      exerciseId: 'pulldown',
      sets: 2,
      reps: { kind: 'fixed' as const, n: 10 },
      load: { kind: 'step' as const, steps },
      tag: 'working' as const,
    });
    const day = { ...must(block.days[0]), items: [line('same', 0), line('up', 1)] };
    const stepRef: PlannedRef = { blockId: 'b1', block: { ...block, days: [day] }, day };
    const base = (id: string) => (id === 'pulldown' ? { value: 40, unit: 'kg' as const } : null);
    const d = draftFromPlan('a', '2026-11-26', stepRef, 'lb', undefined, base);
    // The same weight is known, so it is filled in; a step up waits for what the stack shows.
    expect(d.entries[0]?.sets.map((s) => [s.load, s.unit])).toEqual([
      [40, 'kg'],
      [40, 'kg'],
    ]);
    expect(d.entries[1]?.sets[0]).toMatchObject({ load: null, unit: 'kg', reps: 10 });
    // With no earlier session there is nothing to count from: blank, in the athlete's unit.
    const first = draftFromPlan('a', '2026-11-26', stepRef, 'lb');
    expect(first.entries[0]?.sets[0]).toMatchObject({ load: null, unit: 'lb' });
    // A planned line brought back onto a draft gets the same start.
    const back = withPlan({ ...first, entries: [] }, stepRef, 'lb', base);
    expect(back.entries[0]?.sets[0]).toMatchObject({ load: 40, unit: 'kg' });
  });

  it('starts an empty unplanned draft without a plan', () => {
    expect(draftFromPlan('a', '2026-11-26', null, 'kg')).toMatchObject({
      entries: [],
      type: 'normal',
    });
    expect(draftFromPlan('a', '2026-11-26', null, 'kg').planned).toBeUndefined();
  });
});

describe('withPlan', () => {
  const saved = (entries: Session['entries']): Session => ({
    athleteId: 'a',
    date: '2026-11-26',
    planned: { blockId: 'b1', week: 1, day: 1 },
    type: 'normal',
    entries,
    createdAt: '2026-11-26T20:00:00.000Z',
  });
  const set = {
    load: { value: 100, unit: 'kg' as const },
    reps: 4,
    tag: 'back-off' as const,
    made: true,
  };

  describe('a plan changed after the draft began', () => {
    const day = must(block.days[0]);
    const [rx1, rx2] = day.items;
    const changed = (items: Block['days'][number]['items']): PlannedRef => ({
      blockId: 'b1',
      block,
      day: { ...day, items },
    });

    it('gives an exercise with nothing done its line’s new sets', () => {
      const started = draftFromPlan('a', '2026-11-26', ref, 'lb');
      const next = changed([{ ...must(rx1), sets: 2 }, must(rx2)]);
      const d = withPlan(started, next, 'lb');
      expect(must(d.entries[0]).sets).toHaveLength(2);
      expect(must(d.entries[0]).planned?.sets).toBe(2);
      // The line that didn't change keeps its sets as they were.
      expect(must(d.entries[1]).sets).toBe(must(started.entries[1]).sets);
      expect(withPlan(d, next, 'lb')).toEqual(d);
    });

    it('keeps the sets of an exercise already started', () => {
      const started = draftFromPlan('a', '2026-11-26', ref, 'lb');
      const [first, ...others] = started.entries;
      const begun = {
        ...must(first),
        sets: must(first).sets.map((x, i) => (i === 0 ? { ...x, done: true } : x)),
      };
      const d = withPlan(
        { ...started, entries: [begun, ...others] },
        changed([{ ...must(rx1), sets: 2 }, must(rx2)]),
        'lb',
      );
      expect(must(d.entries[0]).sets.map((x) => x.done)).toEqual([true, false, false]);
      expect(must(d.entries[0]).planned?.sets).toBe(2);
    });

    it('drops an exercise whose line is gone, unless a set is done or it has a note', () => {
      const started = draftFromPlan('a', '2026-11-26', ref, 'lb');
      const onlySquat = changed([must(rx1)]);
      expect(withPlan(started, onlySquat, 'lb').entries.map((e) => e.exerciseId)).toEqual(['sq']);

      const [sq, pu] = started.entries;
      const done = {
        ...must(pu),
        sets: must(pu).sets.map((x) => ({ ...x, done: true })),
      };
      expect(
        withPlan({ ...started, entries: [must(sq), done] }, onlySquat, 'lb').entries,
      ).toHaveLength(2);
      const noted = { ...must(pu), note: 'felt off' };
      expect(
        withPlan({ ...started, entries: [must(sq), noted] }, onlySquat, 'lb').entries,
      ).toHaveLength(2);
    });
  });

  it('brings back planned exercises not logged yet, in plan order, with their plan', () => {
    const d = withPlan(
      draftFromSession(
        's1',
        saved([{ exerciseId: 'pu', prescriptionId: 'rx2', sets: [{ ...set, load: null }] }]),
        'lb',
      ),
      ref,
      'lb',
    );
    expect(d.entries.map((e) => [e.exerciseId, e.prescriptionId])).toEqual([
      ['sq', 'rx1'],
      ['pu', 'rx2'],
    ]);
    expect(must(d.entries[0]).sets.map((s) => s.done)).toEqual([false, false, false]);
    expect(must(d.entries[0]).planned?.id).toBe('rx1');
    expect(must(d.entries[1]).sets).toHaveLength(1);
    expect(must(d.entries[1]).planned?.id).toBe('rx2');
  });

  it('links an exercise added by hand to its planned line, keeping the order it was logged in', () => {
    const d = withPlan(
      draftFromSession(
        's1',
        saved([
          { exerciseId: 'curl', sets: [set] },
          { exerciseId: 'sq', sets: [set] },
        ]),
        'lb',
      ),
      ref,
      'lb',
    );
    // The plan line not logged yet goes after the one before it in the plan.
    expect(d.entries.map((e) => [e.exerciseId, e.prescriptionId])).toEqual([
      ['curl', undefined],
      ['sq', 'rx1'],
      ['pu', 'rx2'],
    ]);
    expect(must(d.entries[1]).sets.map((s) => s.done)).toEqual([true]);
    const r = toSession(d, 'lb', (id) => id === 'pu');
    if (!r.ok) throw new Error(r.reason);
    expect(r.session.entries.map((e) => e.prescriptionId)).toEqual([undefined, 'rx1']);
  });

  it('keeps exercises in the order they were moved to', () => {
    const d = withPlan(
      draftFromSession(
        's1',
        saved([
          { exerciseId: 'pu', prescriptionId: 'rx2', sets: [{ ...set, load: null }] },
          { exerciseId: 'sq', prescriptionId: 'rx1', sets: [set] },
        ]),
        'lb',
      ),
      ref,
      'lb',
    );
    expect(d.entries.map((e) => e.prescriptionId)).toEqual(['rx2', 'rx1']);
  });

  it('leaves a draft alone without a plan, and changes nothing the second time', () => {
    const d = draftFromSession('s1', saved([{ exerciseId: 'sq', sets: [set] }]), 'lb');
    expect(withPlan(d, null, 'lb')).toBe(d);
    const once = withPlan(d, ref, 'lb');
    expect(withPlan(once, ref, 'lb').entries.map((e) => e.key)).toEqual(
      once.entries.map((e) => e.key),
    );
  });
});

/** The same exercise added by hand: no plan line. */
function byHandCopy(e: DraftEntry): DraftEntry {
  const copy = { ...e };
  delete copy.prescriptionId;
  return copy;
}

describe('removeEntry', () => {
  it('keeps a removed planned exercise off the session when it is saved and reopened', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const squat = must(d.entries[0]);
    const pullups = must(d.entries[1]);
    const done = {
      ...d,
      entries: [
        { ...squat, sets: squat.sets.map((s) => ({ ...s, done: true })) },
        { ...pullups, sets: pullups.sets.map((s) => ({ ...s, load: 0, done: true })) },
      ],
    };
    const removed = removeEntry(done, pullups.key);
    expect(removed.entries.map((e) => e.prescriptionId)).toEqual(['rx1']);
    expect(removed.removed).toEqual(['rx2']);

    const r = toSession(removed, 'lb', () => false);
    if (!r.ok) throw new Error(r.reason);
    expect(r.session.removed).toEqual(['rx2']);
    expect(
      sessionSchema.safeParse({ ...r.session, createdAt: '2026-11-26T20:00:00.000Z' }).success,
    ).toBe(true);

    // Reopened: the plan doesn't bring it back.
    const reopened = withPlan(
      draftFromSession('s1', { ...r.session, createdAt: '2026-11-26T20:00:00.000Z' }, 'lb'),
      ref,
      'lb',
    );
    expect(reopened.entries.map((e) => e.prescriptionId)).toEqual(['rx1']);
    expect(reopened.removed).toEqual(['rx2']);
  });

  it('only marks a plan line removed when nothing else on the screen is logged for it', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const extra = { ...must(d.entries[0]), key: 'extra' };
    const two = { ...d, entries: [must(d.entries[0]), extra, must(d.entries[1])] };
    expect(removeEntry(two, 'extra').removed).toBeUndefined();
    // An exercise not on the plan leaves no mark.
    const byHand = { ...d, entries: [...d.entries, byHandCopy(extra)] };
    expect(removeEntry(byHand, 'extra').removed).toBeUndefined();
  });

  it('undo puts the exercise back where it was and clears the mark', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const squat = must(d.entries[0]);
    const removed = removeEntry(d, squat.key);
    const back = restoreEntry(removed, squat, 0);
    expect(back.entries.map((e) => e.key)).toEqual(d.entries.map((e) => e.key));
    expect(back.removed).toBeUndefined();
  });

  it('brings a removed plan line back when the same exercise is added again by hand', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const marked = { ...d, removed: ['rx2', 'gone-from-plan'] };
    const readded = {
      ...marked,
      entries: [
        ...marked.entries.filter((e) => e.prescriptionId !== 'rx2'),
        { ...byHandCopy(must(d.entries[1])), key: 'again' },
      ],
    };
    const merged = withPlan(readded, ref, 'lb');
    expect(merged.entries.map((e) => e.prescriptionId)).toEqual(['rx1', 'rx2']);
    // Only marks for lines still on the plan and still not logged are kept.
    expect(merged.removed).toBeUndefined();
    expect(withPlan(marked, ref, 'lb').removed).toBeUndefined();
  });
});

describe('moveEntry', () => {
  it('moves an exercise up or down one place, and not past either end', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const [first, second] = d.entries.map((e) => e.key);
    const down = moveEntry(d, must(first), 1);
    expect(down.entries.map((e) => e.key)).toEqual([second, first]);
    expect(moveEntry(down, must(first), -1).entries.map((e) => e.key)).toEqual([first, second]);
    expect(moveEntry(d, must(first), -1)).toBe(d);
    expect(moveEntry(d, must(second), 1)).toBe(d);
  });
});

describe('toSession', () => {
  const bw = (id: string) => id === 'pu';

  it('logs only done sets, with their unit, RPE and rep time', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const sq = d.entries[0];
    if (!sq) throw new Error('setup');
    sq.sets[0] = { ...must(sq.sets[0]), done: true, rpe: 6, repTime: 1.1 };
    sq.sets[1] = { ...must(sq.sets[1]), done: true, made: false };
    const r = toSession(d, 'lb', bw);
    if (!r.ok) throw new Error(r.reason);
    expect(r.session.entries).toEqual([
      {
        exerciseId: 'sq',
        prescriptionId: 'rx1',
        sets: [
          {
            load: { value: 120, unit: 'kg' },
            reps: 4,
            tag: 'back-off',
            made: true,
            rpe: 6,
            repTime: 1.1,
          },
          { load: { value: 120, unit: 'kg' }, reps: 4, tag: 'back-off', made: false },
        ],
      },
    ]);
  });

  it('allows bodyweight sets without a load, but not weighted ones', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    must(must(d.entries[1]).sets[0]).done = true;
    expect(toSession(d, 'lb', bw).ok).toBe(true);
    const first = must(d.entries[0]);
    first.sets[0] = { ...must(first.sets[0]), load: null, done: true };
    expect(toSession(d, 'lb', bw, () => 'Squat')).toEqual({
      ok: false,
      reason: 'Squat, set 1 has no weight. Tap Edit on it and type the weight.',
    });
  });

  it('names the exercise and set that has no reps', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const sq = must(d.entries[0]);
    sq.sets[1] = { ...must(sq.sets[1]), reps: null, done: true };
    expect(toSession(d, 'lb', bw, (id) => (id === 'sq' ? 'Squat' : undefined))).toEqual({
      ok: false,
      reason: 'Squat, set 2 has no reps. Tap Edit on it and type the reps.',
    });
  });

  it('refuses a session with nothing done', () => {
    expect(toSession(draftFromPlan('a', '2026-11-26', ref, 'lb'), 'lb', bw).ok).toBe(false);
  });

  it('keeps notes, bodyweight, pain and cardio', () => {
    const d = {
      ...draftFromPlan('a', '2026-11-26', null, 'lb'),
      notes: ' felt good ',
      bodyweight: 201,
      pain: { where: 'left knee', what: 'sharp on descent' },
      cardioMinutes: 40,
    };
    const r = toSession(d, 'lb', bw);
    if (!r.ok) throw new Error(r.reason);
    expect(r.session).toMatchObject({
      notes: 'felt good',
      bodyweight: { value: 201, unit: 'lb' },
      pain: { where: 'left knee', what: 'sharp on descent' },
      cardioMinutes: 40,
    });
  });
});

describe('gear', () => {
  it('starts from the gear it is given, saves it, and reads it back when editing', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb', { sleeves: 'stiff', belt: true });
    expect(d.gear).toEqual({ sleeves: 'stiff', belt: true });
    must(must(d.entries[0]).sets[0]).done = true;
    const r = toSession(d, 'lb', () => false);
    if (!r.ok) throw new Error(r.reason);
    expect(r.session.gear).toEqual({ sleeves: 'stiff', belt: true });
    const again = draftFromSession('s1', { ...r.session, createdAt: '2026-11-26T12:00:00Z' }, 'lb');
    expect(again.gear).toEqual({ sleeves: 'stiff', belt: true });
  });

  it('leaves gear off a session when none was noted (an older draft has none)', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    expect('gear' in d).toBe(false);
    must(must(d.entries[0]).sets[0]).done = true;
    const r = toSession(d, 'lb', () => false);
    if (!r.ok) throw new Error(r.reason);
    expect(r.session.gear).toBeUndefined();
  });
});

describe('how a lift felt', () => {
  it('saves a rating with its exercise, reads it back, and leaves unrated ones without one', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const squat = must(d.entries[0]);
    squat.groove = 'grooved';
    must(squat.sets[0]).done = true;
    must(must(d.entries[1]).sets[0]).done = true;
    const r = toSession(d, 'lb', () => true);
    if (!r.ok) throw new Error(r.reason);
    expect(r.session.entries.map((e) => e.groove)).toEqual(['grooved', undefined]);
    expect('groove' in must(r.session.entries[1])).toBe(false);
    expect(
      sessionSchema.safeParse({ ...r.session, createdAt: '2026-11-26T12:00:00Z' }).success,
    ).toBe(true);
    const again = draftFromSession('s1', { ...r.session, createdAt: '2026-11-26T12:00:00Z' }, 'lb');
    expect(again.entries.map((e) => e.groove)).toEqual(['grooved', undefined]);
  });

  it('refuses a rating that is not off, okay or grooved', () => {
    const set = { load: { value: 100, unit: 'kg' as const }, reps: 4, tag: 'back-off', made: true };
    const entry = { exerciseId: 'sq', sets: [set], groove: 'great' };
    expect(sessionEntrySchema.safeParse(entry).success).toBe(false);
    expect(sessionEntrySchema.safeParse({ ...entry, groove: 'off' }).success).toBe(true);
  });
});

describe('editing and keys', () => {
  it('round-trips a saved session with every set done', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    must(d.entries[0]).sets.forEach((s) => (s.done = true));
    const r = toSession(d, 'lb', () => false);
    if (!r.ok) throw new Error(r.reason);
    const again = draftFromSession('s1', { ...r.session, createdAt: '2026-11-26T12:00:00Z' }, 'lb');
    expect(again.sessionId).toBe('s1');
    expect(again.entries[0]?.sets.every((s) => s.done)).toBe(true);
  });

  it('copies the previous set for the next one, not done and without RPE or time', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const entry = must(d.entries[0]);
    entry.sets[2] = { ...must(entry.sets[2]), rpe: 7, repTime: 1.2, done: true };
    expect(nextSet(entry, 'lb')).toMatchObject({
      load: 120,
      reps: 4,
      rpe: null,
      repTime: null,
      done: false,
    });
  });

  it('switches a set’s unit and the sets after it not done yet, keeping every number', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const entry = must(d.entries[0]);
    entry.sets[0] = { ...must(entry.sets[0]), unit: 'lb', done: true };
    entry.sets[1] = { ...must(entry.sets[1]), unit: 'lb' };
    entry.sets[2] = { ...must(entry.sets[2]), unit: 'lb' };
    const out = withUnit(entry, 1, 'kg');
    expect(out.sets.map((s) => [s.load, s.unit])).toEqual([
      [120, 'lb'],
      [120, 'kg'],
      [120, 'kg'],
    ]);
    // A done set after it keeps its own unit.
    entry.sets[2] = { ...must(entry.sets[2]), done: true };
    expect(withUnit(entry, 1, 'kg').sets[2]?.unit).toBe('lb');
  });

  it('starts an added exercise in the unit it was last logged in', () => {
    const machine = {
      id: 'abd',
      data: {
        name: 'Hip Abduction',
        aliases: [],
        role: 'accessory' as const,
        primary: [],
        secondary: [],
        loadType: 'machine' as const,
        defaultUnit: 'lb' as const,
      },
    };
    expect(newEntry(machine, 'lb', 'kg').sets[0]?.unit).toBe('kg');
    expect(newEntry(machine, 'kg').sets[0]?.unit).toBe('lb');
    expect(
      newEntry({ ...machine, data: { ...machine.data, loadType: 'barbell' } }, 'kg').sets[0]?.unit,
    ).toBe('kg');
  });

  it('keys drafts per athlete, day and planned day', () => {
    expect(
      draftStorageKey({
        athleteId: 'a',
        date: '2026-11-26',
        planned: { blockId: 'b', week: 1, day: 2 },
      }),
    ).toBe('draft:a:2026-11-26:b-1-2');
  });

  it('keeps one key for a planned day, whether new or already saved', () => {
    const planned = { blockId: 'b', week: 1, day: 2 };
    const day = { athleteId: 'a', date: '2026-11-26', planned };
    expect(draftStorageKey({ ...day, sessionId: 's1' })).toBe(draftStorageKey(day));
    // An unplanned session is keyed by its id once saved.
    expect(draftStorageKey({ athleteId: 'a', date: '2026-11-26', sessionId: 's1' })).toBe(
      'draft:a:2026-11-26:s1',
    );
  });
});

describe('drafts left on a phone', () => {
  const planned = { blockId: 'b', week: 1, day: 2 };
  const draft = (extra: object = {}) => ({
    ...draftFromPlan('a', '2026-11-26', ref, 'lb'),
    planned,
    ...extra,
  });
  const saved = [{ id: 's1', data: { athleteId: 'a', planned } }];

  it('saves a draft never sent (older versions kept it until Save was pressed)', () => {
    expect(leftoverAction(draft(), [])).toBe('create');
    expect(leftoverAction(draft({ unsaved: true }), [])).toBe('create');
  });

  it('updates the session of a draft with changes the server doesn’t have', () => {
    expect(leftoverAction(draft({ sessionId: 's1', unsaved: true }), saved)).toBe('update');
  });

  it('leaves a draft whose changes were saved, or whose session was deleted', () => {
    expect(leftoverAction(draft({ sessionId: 's1', unsaved: false }), saved)).toBeNull();
    expect(leftoverAction(draft({ sessionId: 'gone', unsaved: true }), saved)).toBeNull();
  });

  it('never logs a planned day twice', () => {
    expect(leftoverAction(draft({ unsaved: true }), saved)).toBeNull();
    expect(sessionForPlanned(saved, 'a', planned)).toBe('s1');
    // Another athlete's session, or another day, doesn't count.
    expect(sessionForPlanned(saved, 'other', planned)).toBeUndefined();
    expect(sessionForPlanned(saved, 'a', { ...planned, day: 3 })).toBeUndefined();
    expect(sessionForPlanned(saved, 'a', undefined)).toBeUndefined();
  });
});

describe('swaps', () => {
  const set = {
    load: { value: 30, unit: 'lb' as const },
    reps: 12,
    tag: 'working' as const,
    made: true,
  };
  const saved = (entries: Session['entries']): Session => ({
    athleteId: 'a',
    date: '2026-11-26',
    planned: { blockId: 'b1', week: 1, day: 1 },
    type: 'normal',
    entries,
    createdAt: '2026-11-26T20:00:00.000Z',
  });

  it('swaps a planned exercise in its place, keeping the planned sets, and saves what it replaced', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const swapped = swapEntry(d, must(d.entries[1]).key, 'push');
    const e = must(swapped.entries[1]);
    expect(e).toMatchObject({ exerciseId: 'push', replaces: 'rx2' });
    expect(e.prescriptionId).toBeUndefined();
    expect(e.planned?.exerciseId).toBe('pu');
    expect(e.sets).toHaveLength(2);
    const done = {
      ...swapped,
      entries: swapped.entries.map((x) => ({
        ...x,
        sets: x.sets.map((y) => ({ ...y, load: 30, reps: 12, done: x.key === e.key })),
      })),
    };
    const r = toSession(done, 'lb', () => false);
    if (!r.ok) throw new Error(r.reason);
    expect(r.session.entries).toEqual([
      expect.objectContaining({ exerciseId: 'push', replaces: 'rx2' }),
    ]);
  });

  it('swapping back to the planned exercise undoes the swap', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const key = must(d.entries[1]).key;
    const back = swapEntry(swapEntry(d, key, 'push'), key, 'pu');
    expect(must(back.entries[1])).toMatchObject({ exerciseId: 'pu', prescriptionId: 'rx2' });
    expect(must(back.entries[1]).replaces).toBeUndefined();
  });

  it('folds in an exercise already added by hand, so a swap made after the fact keeps its sets', () => {
    // Logged as: the planned pull-ups left empty, pushdowns added by hand.
    const d = withPlan(
      draftFromSession('s1', saved([{ exerciseId: 'push', sets: [set, set] }]), 'lb'),
      ref,
      'lb',
    );
    expect(d.entries.map((e) => e.exerciseId)).toEqual(['sq', 'pu', 'push']);
    const swapped = swapEntry(d, must(d.entries[1]).key, 'push');
    expect(swapped.entries.map((e) => [e.exerciseId, e.replaces])).toEqual([
      ['sq', undefined],
      ['push', 'rx2'],
    ]);
    expect(must(swapped.entries[1]).sets.every((x) => x.done)).toBe(true);
  });

  it('refuses to swap an exercise with a set already done, or one not on the plan', () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    const first = must(d.entries[0]);
    const started = {
      ...d,
      entries: d.entries.map((e) =>
        e.key === first.key ? { ...e, sets: e.sets.map((x, i) => ({ ...x, done: i === 0 })) } : e,
      ),
    };
    expect(swapEntry(started, first.key, 'push')).toBe(started);
    const extra = withPlan(
      draftFromSession('s1', saved([{ exerciseId: 'curl', sets: [set] }]), 'lb'),
      ref,
      'lb',
    );
    expect(swapEntry(extra, must(extra.entries[2]).key, 'push')).toBe(extra);
  });

  it('puts a saved swap back in its plan line’s place, without the planned exercise', () => {
    const d = withPlan(
      draftFromSession('s1', saved([{ exerciseId: 'push', replaces: 'rx2', sets: [set] }]), 'lb'),
      ref,
      'lb',
    );
    expect(d.entries.map((e) => [e.exerciseId, e.prescriptionId, e.replaces])).toEqual([
      ['sq', 'rx1', undefined],
      ['push', undefined, 'rx2'],
    ]);
    expect(must(d.entries[1]).planned?.id).toBe('rx2');
  });

  it('a saved entry follows its plan line or replaces it, never both', () => {
    const base = saved([{ exerciseId: 'push', replaces: 'rx2', sets: [set] }]);
    expect(sessionSchema.safeParse(base).success).toBe(true);
    const both = saved([
      { exerciseId: 'push', replaces: 'rx2', prescriptionId: 'rx2', sets: [set] },
    ]);
    expect(sessionSchema.safeParse(both).success).toBe(false);
  });

  it('turns a swap into the plan line once the plan names that exercise', () => {
    const fixed: PlannedRef = {
      ...ref,
      day: {
        ...ref.day,
        items: ref.day.items.map((p) => (p.id === 'rx2' ? { ...p, exerciseId: 'push' } : p)),
      },
    };
    const d = withPlan(
      draftFromSession('s1', saved([{ exerciseId: 'push', replaces: 'rx2', sets: [set] }]), 'lb'),
      fixed,
      'lb',
    );
    expect(must(d.entries[1])).toMatchObject({ exerciseId: 'push', prescriptionId: 'rx2' });
    expect(must(d.entries[1]).replaces).toBeUndefined();
  });
});

describe('opening a day: the phone’s copy or the server’s', () => {
  const noBw = () => false;
  const done = () => {
    const d = draftFromPlan('a', '2026-11-26', ref, 'lb');
    must(d.entries[0]).sets.forEach((s, i) => (s.done = i === 0));
    return d;
  };
  const savedAs = (d: ReturnType<typeof done>) => {
    const r = toSession(d, 'lb', noBw);
    if (!r.ok) throw new Error(r.reason);
    return { id: 's1', data: { ...r.session, createdAt: '2026-11-26T12:00:00Z' } };
  };

  it('opens the phone’s copy when nothing is saved yet', () => {
    const d = done();
    expect(phoneCopy(d, undefined, 'lb', noBw)).toBe(d);
    expect(phoneCopy(null, undefined, 'lb', noBw)).toBeNull();
  });

  it('opens the phone’s copy when it has changes, or the same sets (it keeps sets not done)', () => {
    const d = done();
    const saved = savedAs(d);
    expect(phoneCopy({ ...d, sessionId: 's1', unsaved: false }, saved, 'lb', noBw)).not.toBeNull();
    const changed = { ...d, sessionId: 's1', notes: 'heavy', unsaved: true };
    expect(phoneCopy(changed, saved, 'lb', noBw)).toBe(changed);
  });

  it('opens the server’s copy when it was edited elsewhere since', () => {
    const d = done();
    const saved = savedAs({ ...d, notes: 'fixed by the coach' });
    expect(phoneCopy({ ...d, sessionId: 's1', unsaved: false }, saved, 'lb', noBw)).toBeNull();
  });

  it('never opens a copy that would log the day a second time', () => {
    const d = done();
    expect(phoneCopy(d, savedAs(d), 'lb', noBw)).toBeNull();
  });

  it('opens a copy whose session was deleted elsewhere as new', () => {
    const out = phoneCopy({ ...done(), sessionId: 'gone', unsaved: false }, undefined, 'lb', noBw);
    expect(out?.sessionId).toBeUndefined();
  });
});

describe('back-offs that follow the single', () => {
  const lb = (value: number) => ({ value, unit: 'lb' as const });
  const one = { exerciseId: 'bp', sets: 1, reps: { kind: 'fixed' as const, n: 1 } };
  const benchDay: PlannedRef = {
    ...ref,
    day: {
      week: 1,
      day: 1,
      items: [
        {
          id: 'pu',
          exerciseId: 'pu',
          sets: 1,
          reps: { kind: 'fixed', n: 8 },
          load: { kind: 'open' },
          tag: 'working',
        },
        { ...one, id: 'lwu', load: { kind: 'weight', weight: lb(210) }, tag: 'last-warm-up' },
        { ...one, id: 'top', load: { kind: 'open' }, rpe: { min: 8, max: 8 }, tag: 'top' },
        {
          id: 'bo',
          exerciseId: 'bp',
          sets: 3,
          reps: { kind: 'fixed', n: 4 },
          load: { kind: 'ofSingle', percent: 85, roundTo: 5 },
          tag: 'back-off',
        },
        {
          id: 'row',
          exerciseId: 'row',
          sets: 1,
          reps: { kind: 'fixed', n: 8 },
          load: { kind: 'open' },
          tag: 'working',
        },
      ],
    },
  };
  type D = ReturnType<typeof draftFromPlan>;
  const start = () => followSingle(draftFromPlan('a', '2026-11-26', benchDay, 'lb'));
  /** The draft with one set of a plan line changed, then the back-offs brought in line. */
  const change = (d: D, line: string, i: number, patch: object): D =>
    followSingle({
      ...d,
      entries: d.entries.map((e) =>
        e.prescriptionId === line
          ? { ...e, sets: e.sets.map((x, j) => (j === i ? { ...x, ...patch } : x)) }
          : e,
      ),
    });
  const loads = (d: D) =>
    must(d.entries.find((e) => e.prescriptionId === 'bo')).sets.map((x) => x.load);

  it('fills them from the single once it is made, not from the last warm-up', () => {
    let d = change(start(), 'lwu', 0, { done: true });
    expect(loads(d)).toEqual([null, null, null]);
    d = change(d, 'top', 0, { load: 225 });
    expect(loads(d)).toEqual([null, null, null]);
    d = change(d, 'top', 0, { done: true });
    expect(loads(d)).toEqual([190, 190, 190]);
    expect(followSingle(d)).toEqual(d);
  });

  it('follows a corrected single, but never a finished set or a weight typed in', () => {
    let d = change(start(), 'top', 0, { load: 225, done: true });
    d = change(d, 'bo', 0, { done: true });
    d = change(d, 'bo', 1, { load: 200 });
    d = change(d, 'top', 0, { load: 240 });
    expect(loads(d)).toEqual([190, 200, 205]);
    // Opening a finished set again to fix its RPE keeps the weight that was lifted.
    d = change(d, 'bo', 0, { done: false });
    expect(loads(d)[0]).toBe(190);
    // A box being retyped isn't filled in again under the athlete's thumb.
    d = change(d, 'bo', 2, { load: null });
    expect(loads(d)[2]).toBeNull();
  });

  it('leaves them blank after a missed single, and takes a filled-in weight off again', () => {
    let d = change(start(), 'top', 0, { load: 225, done: true });
    expect(loads(d)).toEqual([190, 190, 190]);
    d = change(d, 'top', 0, { made: false, reps: 0 });
    expect(loads(d)).toEqual([null, null, null]);
  });

  it('saves only what was lifted, with no trace of how the weight was filled in', () => {
    let d = change(start(), 'top', 0, { load: 225, done: true });
    d = change(d, 'bo', 0, { done: true });
    const r = toSession(d, 'lb', () => false);
    if (!r.ok) throw new Error(r.reason);
    expect(r.session.entries.map((e) => e.sets)).toEqual([
      [{ load: lb(225), reps: 1, tag: 'top', made: true }],
      [{ load: lb(190), reps: 4, tag: 'back-off', made: true }],
    ]);
    // Left after the single: coming back fills the back-offs from the saved one.
    const saved = {
      ...r.session,
      entries: r.session.entries.slice(0, 1),
      createdAt: '2026-11-26T20:00:00.000Z',
    };
    const back = followSingle(withPlan(draftFromSession('s1', saved, 'lb'), benchDay, 'lb'));
    expect(loads(back)).toEqual([190, 190, 190]);
  });

  it('counts from the single, not from back-offs that are singles themselves', () => {
    let d = change(start(), 'top', 0, { load: 225, done: true });
    // The first back-off line is heavy singles; a second line follows it.
    const bo = must(d.entries.find((e) => e.prescriptionId === 'bo'));
    d = {
      ...d,
      entries: d.entries.flatMap((e) =>
        e === bo
          ? [
              {
                ...bo,
                key: 'heavy',
                prescriptionId: 'heavy',
                sets: bo.sets.map((x) => ({ ...x, load: 202.5, reps: 1, done: true })),
              },
              bo,
            ]
          : [e],
      ),
    };
    expect(loads(followSingle(d))).toEqual([190, 190, 190]);
  });

  it('knows when no single is left to count from', () => {
    const d = start();
    const single = (x: D) => singleFor(x, must(x.entries.find((e) => e.prescriptionId === 'bo')));
    expect(single(d)).toBeNull();
    const top = must(d.entries.find((e) => e.prescriptionId === 'top'));
    expect(single(removeEntry(d, top.key))).toBe('none');
    expect(single(swapEntry(d, top.key, 'pbp'))).toBe('none');
  });

  it('counts from an earlier day’s single when today has none, and today’s once there is one', () => {
    const earlier = () => ({ ...lb(225), date: '2026-11-24' });
    const noTop = (d: D) =>
      removeEntry(d, must(d.entries.find((e) => e.prescriptionId === 'top')).key);
    const d = followSingle(noTop(start()), earlier);
    expect(loads(d)).toEqual([190, 190, 190]);
    const bo = must(d.entries.find((e) => e.prescriptionId === 'bo'));
    expect(singleFor(d, bo, earlier)).toEqual({ ...lb(225), date: '2026-11-24' });
    expect(loads(followSingle(noTop(start()), () => 'missed-earlier'))).toEqual([null, null, null]);
    // A single still to do, made or missed today comes first.
    expect(loads(followSingle(start(), earlier))).toEqual([null, null, null]);
    const today = change(start(), 'top', 0, { load: 240, done: true });
    expect(loads(followSingle(today, earlier))).toEqual([205, 205, 205]);
    const missed = change(start(), 'top', 0, { load: 240, done: true, made: false, reps: 0 });
    expect(loads(followSingle(missed, earlier))).toEqual([null, null, null]);
  });

  it('groups the three steps and moves them as one, others past the whole group', () => {
    const ids = (d: D) => entryGroups(d.entries).map((g) => g.map((e) => e.prescriptionId));
    const d = start();
    expect(ids(d)).toEqual([['pu'], ['lwu', 'top', 'bo'], ['row']]);
    const keyOf = (id: string) => must(d.entries.find((e) => e.prescriptionId === id)).key;
    expect(ids(moveEntry(d, keyOf('bo'), -1))).toEqual([['lwu', 'top', 'bo'], ['pu'], ['row']]);
    expect(ids(moveEntry(d, keyOf('row'), -1))).toEqual([['pu'], ['row'], ['lwu', 'top', 'bo']]);
    // Two plain lines of one exercise stay separate cards.
    const plain = d.entries.filter((e) => e.prescriptionId !== 'bo');
    expect(entryGroups(plain)).toHaveLength(4);
  });
});
