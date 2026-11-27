import { describe, expect, it } from 'vitest';
import {
  draftFromPlan,
  draftFromSession,
  draftStorageKey,
  nextSet,
  toSession,
} from './logDraft.js';
import type { Block } from './schemas.js';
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

  it('starts an empty unplanned draft without a plan', () => {
    expect(draftFromPlan('a', '2026-11-26', null, 'kg')).toMatchObject({
      entries: [],
      type: 'normal',
    });
    expect(draftFromPlan('a', '2026-11-26', null, 'kg').planned).toBeUndefined();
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

  it('keys drafts per athlete, day and planned day', () => {
    expect(
      draftStorageKey({
        athleteId: 'a',
        date: '2026-11-26',
        planned: { blockId: 'b', week: 1, day: 2 },
      }),
    ).toBe('draft:a:2026-11-26:b-1-2');
  });
});
