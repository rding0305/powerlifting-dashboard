import { describe, expect, it } from 'vitest';
import { reminderFor } from './reminders.js';
import type { Block, Exercise, Session } from './schemas.js';

const squat: Exercise = {
  name: 'Squat',
  aliases: [],
  role: 'competition',
  lift: 'squat',
  primary: ['quads'],
  secondary: [],
  loadType: 'barbell',
  defaultUnit: 'lb',
};
const exercises = new Map([['sq', squat]]);
const rx = (id: string, value: number) => ({
  id,
  exerciseId: 'sq',
  sets: 1,
  reps: { kind: 'fixed' as const, n: 1 },
  load: { kind: 'weight' as const, weight: { value, unit: 'lb' as const } },
  tag: 'top' as const,
});
const block = (over: Partial<Block['days'][number]> = {}): Block => ({
  athleteId: 'k',
  name: 'Mesocycle 1',
  type: 'strength',
  startDate: '2026-11-30',
  weeks: 1,
  daysPerWeek: 1,
  status: 'active',
  days: [{ week: 1, day: 1, date: '2026-11-30', items: [rx('a', 150), rx('b', 140)], ...over }],
});
const logged = (date: string, planned?: Session['planned']) => ({
  id: 's',
  data: {
    athleteId: 'k',
    date,
    type: 'normal',
    entries: [],
    createdAt: `${date}T15:00:00.000Z`,
    ...(planned ? { planned } : {}),
  } as Session,
});

describe('reminderFor', () => {
  it('names the day and its first exercise, and opens Today', () => {
    expect(
      reminderFor([{ id: 'b', data: block() }], [], exercises, 'k', '2026-11-30', 'lb'),
    ).toEqual({
      title: 'Workout today: Mesocycle 1, week 1 day 1',
      body: 'Squat 1 × 1 @ 150 lb, then 1 more.',
      url: '/today',
    });
  });

  it('stays quiet on a rest day, a skipped day, or a day already logged', () => {
    const blocks = [{ id: 'b', data: block() }];
    expect(reminderFor(blocks, [], exercises, 'k', '2026-12-01', 'lb')).toBeNull();
    expect(
      reminderFor(
        [{ id: 'b', data: block({ skipped: { reason: 'travel' } }) }],
        [],
        exercises,
        'k',
        '2026-11-30',
        'lb',
      ),
    ).toBeNull();
    expect(
      reminderFor(
        blocks,
        [logged('2026-11-29', { blockId: 'b', week: 1, day: 1 })],
        exercises,
        'k',
        '2026-11-30',
        'lb',
      ),
    ).toBeNull();
    expect(
      reminderFor(blocks, [logged('2026-11-30')], exercises, 'k', '2026-11-30', 'lb'),
    ).toBeNull();
    // Someone else's plan is not this person's.
    expect(reminderFor(blocks, [], exercises, 'r', '2026-11-30', 'lb')).toBeNull();
  });
});
