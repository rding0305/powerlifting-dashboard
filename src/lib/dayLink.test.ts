import { describe, expect, it } from 'vitest';
import { dayFromSession } from './dayLink.js';
import type { DayLog, Session } from './schemas.js';

const session = (over: Partial<Session> = {}): Session => ({
  athleteId: 'a1',
  date: '2026-12-09',
  type: 'normal',
  entries: [],
  createdAt: '2026-12-09T20:00:00Z',
  ...over,
});

const day = (over: Partial<DayLog> = {}): DayLog => ({
  athleteId: 'a1',
  date: '2026-12-09',
  firstEntered: {},
  ...over,
});

const lb = (value: number) => ({ value, unit: 'lb' as const });

describe('the workout fills the daily log', () => {
  it('puts a new bodyweight and cardio into an empty day, cardio as the incline walk', () => {
    expect(
      dayFromSession(undefined, session({ bodyweight: lb(215.4), cardioMinutes: 30 }), undefined),
    ).toEqual({ bodyweight: lb(215.4), inclineWalk: { done: true, minutes: 30 } });
  });

  it('saves nothing when the workout has neither, or the day already matches', () => {
    expect(dayFromSession(undefined, session(), undefined)).toBeNull();
    expect(
      dayFromSession(
        undefined,
        session({ bodyweight: lb(215.4), cardioMinutes: 30 }),
        day({ bodyweight: lb(215.4), inclineWalk: { done: true, minutes: 30 } }),
      ),
    ).toBeNull();
  });

  it('passes on a change made in the workout', () => {
    const before = session({ bodyweight: lb(2154), cardioMinutes: 30 });
    const after = session({ bodyweight: lb(215.4), cardioMinutes: 35 });
    expect(
      dayFromSession(
        before,
        after,
        day({ bodyweight: lb(2154), inclineWalk: { done: true, minutes: 30 } }),
      ),
    ).toEqual({ bodyweight: lb(215.4), inclineWalk: { done: true, minutes: 35 } });
  });

  it('leaves a daily log changed since alone when the workout values did not change', () => {
    const s = session({ bodyweight: lb(215.4), cardioMinutes: 30 });
    expect(
      dayFromSession(s, s, day({ bodyweight: lb(214), inclineWalk: { done: true, minutes: 45 } })),
    ).toBeNull();
  });

  it('fills a day still empty, so a daily-log save that failed is tried again', () => {
    const s = session({ bodyweight: lb(215.4), cardioMinutes: 30 });
    expect(dayFromSession(s, s, undefined)).toEqual({
      bodyweight: lb(215.4),
      inclineWalk: { done: true, minutes: 30 },
    });
    expect(dayFromSession(s, s, day({ inclineWalk: { done: false } }))).toEqual({
      bodyweight: lb(215.4),
      inclineWalk: { done: true, minutes: 30 },
    });
  });

  it('clears what the workout put in when its box is emptied, but not a different entry', () => {
    const before = session({ bodyweight: lb(215.4), cardioMinutes: 30 });
    const after = session();
    expect(
      dayFromSession(
        before,
        after,
        day({ bodyweight: lb(215.4), inclineWalk: { done: true, minutes: 30 } }),
      ),
    ).toEqual({ bodyweight: null, inclineWalk: null });
    expect(
      dayFromSession(
        before,
        after,
        day({ bodyweight: lb(214), inclineWalk: { done: true, minutes: 45 } }),
      ),
    ).toBeNull();
  });

  it('treats 0 cardio minutes as no walk', () => {
    expect(dayFromSession(undefined, session({ cardioMinutes: 0 }), undefined)).toBeNull();
  });

  it('compares with the earlier workout only for the same person and date', () => {
    const before = session({ date: '2026-12-08', bodyweight: lb(215.4) });
    const after = session({ bodyweight: lb(215.4) });
    expect(dayFromSession(before, after, day({ bodyweight: lb(214) }))).toEqual({
      bodyweight: lb(215.4),
    });
  });
});
