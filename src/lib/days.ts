/**
 * Day arithmetic on plain "YYYY-MM-DD" strings (UTC midnight underneath, so no time zone can move a
 * day). Only "when was this entered" depends on the clock, and that uses the coach's time zone.
 */
import { todayIn } from './dates.js';

const MS_PER_DAY = 86_400_000;

function toUtc(date: string): number {
  return Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)),
  );
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Shift a date by n days (n may be negative). */
export function addDays(date: string, n: number): string {
  return fromUtc(toUtc(date) + n * MS_PER_DAY);
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / MS_PER_DAY);
}

/** 0 = Monday … 6 = Sunday. */
export function weekday(date: string): number {
  return (new Date(toUtc(date)).getUTCDay() + 6) % 7;
}

/** The Monday of the week `date` falls in (weeks run Monday to Sunday). */
export function weekStart(date: string): string {
  return addDays(date, -weekday(date));
}

/**
 * True when something for `date` was entered (an ISO instant) on that day or within `days` days
 * after it, by the coach's calendar. Entries made before the day began never count.
 */
export function enteredWithin(date: string, enteredAt: string, days: number): boolean {
  const enteredOn = todayIn(new Date(enteredAt));
  return enteredOn >= date && enteredOn <= addDays(date, days);
}
