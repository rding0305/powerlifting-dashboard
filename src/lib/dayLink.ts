/**
 * The workout's bodyweight and cardio minutes fill that day's daily log (coach, 2026-12-09), so
 * the Weight chart, the weekly incline walk and the Board count them. Cardio counts as the incline
 * walk. The workout passes on its own changes; a daily-log entry changed since is left alone
 * unless the day is still empty.
 */
import type { DayLog, Session } from './schemas.js';

type Weight = NonNullable<Session['bodyweight']>;

/** The daily-log fields a workout fills; null clears one. */
export interface LinkedDayValues {
  bodyweight?: Weight | null;
  inclineWalk?: { done: boolean; minutes?: number } | null;
}

const sameWeight = (a: Weight | undefined, b: Weight | undefined) =>
  a?.value === b?.value && a?.unit === b?.unit;

const minutesOf = (s: Session | undefined) =>
  s?.cardioMinutes !== undefined && s.cardioMinutes > 0 ? s.cardioMinutes : undefined;

/**
 * What to save in the daily log after saving `next` over `prev` (the stored workout, if any), or
 * null for nothing. `day` is that person's daily log for the workout's date.
 */
export function dayFromSession(
  prev: Session | undefined,
  next: Session,
  day: DayLog | undefined,
): LinkedDayValues | null {
  const before = prev?.athleteId === next.athleteId && prev.date === next.date ? prev : undefined;
  const values: LinkedDayValues = {};

  const weight = next.bodyweight && next.bodyweight.value > 0 ? next.bodyweight : undefined;
  const hadWeight = before?.bodyweight;
  if (weight) {
    const changed = !sameWeight(hadWeight, weight) || !day?.bodyweight;
    if (changed && !sameWeight(day?.bodyweight, weight)) values.bodyweight = weight;
  } else if (hadWeight && sameWeight(day?.bodyweight, hadWeight)) {
    values.bodyweight = null;
  }

  const minutes = minutesOf(next);
  const hadMinutes = minutesOf(before);
  const walk = day?.inclineWalk;
  if (minutes !== undefined) {
    const changed = hadMinutes !== minutes || walk?.done !== true;
    if (changed && !(walk?.done === true && walk.minutes === minutes)) {
      values.inclineWalk = { done: true, minutes };
    }
  } else if (hadMinutes !== undefined && walk?.minutes === hadMinutes) {
    values.inclineWalk = null;
  }

  return Object.keys(values).length > 0 ? values : null;
}
