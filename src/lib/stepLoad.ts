/**
 * A load planned as steps from last time (coach, 2026-12-10): for a machine whose stack the coach
 * doesn't know, the plan says "1 step up" and counts from the heaviest working set of the
 * athlete's last session on that exercise. The athlete moves the pin and types what the stack
 * shows.
 */
import type { LoggedSet, PlannedLoad } from './schemas.js';
import type { Weight } from './commonSchemas.js';
import { toKg } from './units.js';

export type StepLoad = Extract<PlannedLoad, { kind: 'step' }>;

/** The steps the block editor offers. */
export const STEP_CHOICES = [-1, 0, 1, 2] as const;

/** "1 step up", "2 steps down", or "last time's weight" for no step. */
export function stepText(steps: number): string {
  if (steps === 0) return 'last time’s weight';
  const n = Math.abs(steps);
  return `${String(n)} ${n === 1 ? 'step' : 'steps'} ${steps > 0 ? 'up' : 'down'}`;
}

/** The heaviest working set's load (warm-ups don't count), as it was entered; null if none. */
export function heaviestWorking(sets: readonly LoggedSet[]): Weight | null {
  let best: Weight | null = null;
  for (const s of sets) {
    if (s.tag === 'warm-up' || s.tag === 'last-warm-up' || s.load === null) continue;
    if (!best || toKg(s.load) > toKg(best)) best = s.load;
  }
  return best;
}
