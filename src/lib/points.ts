/**
 * Habits and the leaderboard (spec part 6). Two scores per person per day:
 *  - Logging: for putting data in (capped at 8 a day);
 *  - Healthy habits: for meeting the person's own targets. Never for weight change.
 * Anything earns points only if first entered within 3 days after the day it is for.
 */
import { addDays, enteredWithin, weekStart } from './days.js';
import type { DayLog, Session, Target } from './schemas.js';
import { isWorkingSet } from './training.js';

export const POINTS_WINDOW_DAYS = 3;
export const LOGGING_DAILY_CAP = 8;

/** The target record in effect on `date` (latest effectiveFrom on or before it), or null. */
export function targetOn(targets: readonly Target[], date: string): Target | null {
  let best: Target | null = null;
  for (const t of targets) {
    if (t.effectiveFrom <= date && (!best || t.effectiveFrom > best.effectiveFrom)) best = t;
  }
  return best;
}

/** One person's incline walks in the week (Monday to Sunday) that `date` falls in. */
export interface WalkWeek {
  /** The week's Monday. */
  from: string;
  minutes: number;
  walks: number;
  /** Walks ticked done without minutes, so the minutes read low. */
  withoutMinutes: number;
  /** The weekly minutes target in effect at the end of the week, or null. */
  target: number | null;
}

export function walkWeek(
  days: readonly DayLog[],
  targets: readonly Target[],
  date: string,
): WalkWeek {
  const from = weekStart(date);
  const to = addDays(from, 6);
  const out: WalkWeek = { from, minutes: 0, walks: 0, withoutMinutes: 0, target: null };
  for (const d of days) {
    if (d.date < from || d.date > to || d.inclineWalk?.done !== true) continue;
    out.walks += 1;
    const m = d.inclineWalk.minutes;
    if (m === undefined) out.withoutMinutes += 1;
    else out.minutes += m;
  }
  out.target = targetOn(targets, to)?.inclineWalkWeekMinutes ?? null;
  return out;
}

const counts = (day: DayLog | null, field: keyof DayLog['firstEntered']) => {
  const at = day?.firstEntered[field];
  return day !== null && at !== undefined && enteredWithin(day.date, at, POINTS_WINDOW_DAYS);
};

const sessionCounts = (s: Session) => enteredWithin(s.date, s.createdAt, POINTS_WINDOW_DAYS);

/** A session that logged at least one set. */
const hasSets = (s: Session) => s.entries.some((e) => e.sets.length > 0);

export interface LoggingBreakdown {
  bodyweight: number;
  nutrition: number;
  steps: number;
  inclineWalk: number;
  sleep: number;
  session: number;
  setDetail: number;
  total: number;
}

/** Logging points for one person on one day. `sessions` are that person's sessions that day. */
export function loggingPoints(day: DayLog | null, sessions: readonly Session[]): LoggingBreakdown {
  const nutrition =
    day !== null && (['calories', 'protein', 'carbs', 'fat'] as const).every((f) => counts(day, f));
  const counted = sessions.filter((s) => hasSets(s) && sessionCounts(s));
  const detailed = counted.some((s) => {
    const working = s.entries.flatMap((e) => e.sets).filter(isWorkingSet);
    return (
      working.length > 0 &&
      working.every((set) => set.rpe !== undefined || set.repTime !== undefined)
    );
  });
  const b = {
    bodyweight: counts(day, 'bodyweight') ? 1 : 0,
    nutrition: nutrition ? 1 : 0,
    steps: counts(day, 'steps') ? 1 : 0,
    inclineWalk: counts(day, 'inclineWalk') ? 1 : 0,
    sleep: counts(day, 'sleepHours') ? 1 : 0,
    session: counted.length > 0 ? 2 : 0,
    setDetail: detailed ? 1 : 0,
  };
  const sum = Object.values(b).reduce((a, n) => a + n, 0);
  return { ...b, total: Math.min(LOGGING_DAILY_CAP, sum) };
}

export type HabitKey =
  'calories' | 'protein' | 'carbs' | 'fat' | 'steps' | 'inclineWalk' | 'sleep' | 'plannedSession';

/** ✓ hit, ✗ missed (logged but outside the target), blank: not logged or no target. */
export type HabitStatus = 'hit' | 'missed' | 'blank';

const inRange = (v: number, r: { min: number; max: number }) => v >= r.min && v <= r.max;

/**
 * Each habit's status for one day. A missing target or a missing value is blank, never missed.
 * `plannedToday` says a planned day fell on this date; `plannedDone` that a session linked to it
 * was logged on this date or one day either side.
 */
export function habitStatuses(
  day: DayLog | null,
  target: Target | null,
  planned: { plannedToday: boolean; plannedDone: boolean },
): Record<HabitKey, HabitStatus> {
  const check = (
    value: number | undefined,
    test: ((v: number) => boolean) | undefined,
  ): HabitStatus => (value === undefined || !test ? 'blank' : test(value) ? 'hit' : 'missed');
  const within = (r: { min: number; max: number } | undefined) =>
    r ? (v: number) => inRange(v, r) : undefined;
  const t = target;
  const steps = t?.steps;
  return {
    calories: check(day?.calories, within(t?.calories)),
    protein: check(day?.protein, within(t?.protein)),
    carbs: check(day?.carbs, within(t?.carbs)),
    fat: check(day?.fat, within(t?.fat)),
    steps: check(day?.steps, steps ? (v) => v >= steps.min : undefined),
    inclineWalk:
      !t?.inclineWalk || day?.inclineWalk === undefined
        ? 'blank'
        : day.inclineWalk.done
          ? 'hit'
          : 'missed',
    sleep: check(day?.sleepHours, within(t?.sleepHours)),
    plannedSession: !planned.plannedToday ? 'blank' : planned.plannedDone ? 'hit' : 'missed',
  };
}

const HABIT_FIELD: Partial<Record<HabitKey, keyof DayLog['firstEntered']>> = {
  calories: 'calories',
  protein: 'protein',
  carbs: 'carbs',
  fat: 'fat',
  steps: 'steps',
  inclineWalk: 'inclineWalk',
  sleep: 'sleepHours',
};

/**
 * Healthy-habits points for one day: +1 per daily-log target hit (if entered in time) and +2 for
 * a planned session done (if that session was saved in time).
 */
export function healthyPoints(
  day: DayLog | null,
  target: Target | null,
  planned: { plannedToday: boolean; doneSession: Session | null },
): { byHabit: Partial<Record<HabitKey, number>>; total: number } {
  const statuses = habitStatuses(day, target, {
    plannedToday: planned.plannedToday,
    plannedDone: planned.doneSession !== null,
  });
  const byHabit: Partial<Record<HabitKey, number>> = {};
  for (const [key, field] of Object.entries(HABIT_FIELD) as [
    HabitKey,
    keyof DayLog['firstEntered'],
  ][]) {
    if (statuses[key] === 'hit' && counts(day, field)) byHabit[key] = 1;
  }
  if (
    statuses.plannedSession === 'hit' &&
    planned.doneSession &&
    sessionCounts(planned.doneSession)
  ) {
    byHabit.plannedSession = 2;
  }
  return { byHabit, total: Object.values(byHabit).reduce((a, n) => a + n, 0) };
}

export type Period = 'week' | 'month' | 'year' | 'all';

/** The first day of the period containing `today` (null for all time). */
export function periodStart(period: Period, today: string): string | null {
  if (period === 'week') return weekStart(today);
  if (period === 'month') return `${today.slice(0, 7)}-01`;
  if (period === 'year') return `${today.slice(0, 4)}-01-01`;
  return null;
}

export interface Standing {
  athleteId: string;
  points: number;
  /** 1-based; people with equal points share a rank. */
  rank: number;
}

/** Rank totals, highest first; ties share a rank and the next rank skips (1, 1, 3). */
export function rank(totals: ReadonlyMap<string, number>): Standing[] {
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return sorted.map(([athleteId, points]) => ({
    athleteId,
    points,
    rank: 1 + sorted.filter(([, p]) => p > points).length,
  }));
}

/** Every date from `from` to `to` inclusive. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
