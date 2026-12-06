/** The parking lot's wording: how long an idea has waited, and when it has waited long enough. */
import { daysBetween } from './days.js';

/** Six weeks parked: if it still seems worth doing, it has earned a slot in the next block. */
export const READY_AFTER_DAYS = 42;

/** "Parked today", "Parked 9 days", "Parked 3 weeks". */
export function parkedFor(parkedOn: string, today: string): string {
  const days = Math.max(0, daysBetween(parkedOn, today));
  if (days === 0) return 'Parked today';
  if (days < 14) return `Parked ${String(days)} ${days === 1 ? 'day' : 'days'}`;
  return `Parked ${String(Math.floor(days / 7))} weeks`;
}

/** Parked long enough to consider for the next block. */
export function isReady(parkedOn: string, today: string): boolean {
  return daysBetween(parkedOn, today) >= READY_AFTER_DAYS;
}
