/**
 * Estimated one-rep max (e1RM) from a logged set, and tested maxes.
 *
 * Sources, in order of trust:
 *  - tested: a made single at RPE 9.5 or more, or a made attempt;
 *  - rpe: the RPE chart (reps + reps in reserve → % of 1RM), when RPE is logged and
 *    reps + RIR is at most 13;
 *  - amrap: Epley, only for a set taken to (near) failure: an AMRAP prescription or RPE 10.
 *
 * A set logged below RPE 6 makes no estimate: the coach doesn't trust RPE that far from failure,
 * and the chart turns a few reps at RPE 1 into a max far above anything lifted.
 *
 * Deliberately no estimate from a submaximal set without RPE: with this program's 4–10+ reps in
 * reserve, Epley on a double at 76% would report a "max" far below the real one.
 *
 * CHART VALUES: the widely published RTS-style chart, written from memory and NOT verified
 * against a source in this repo. The coach should check them against the chart they use.
 */
import type { LoggedSet } from './schemas.js';
import { toKg } from './units.js';

/** % of 1RM indexed by reps-to-failure (reps + RIR) in half steps, from 1 to 13. */
const CHART: Record<string, number> = {
  '1': 100,
  '1.5': 97.8,
  '2': 95.5,
  '2.5': 93.9,
  '3': 92.2,
  '3.5': 90.7,
  '4': 89.2,
  '4.5': 87.8,
  '5': 86.3,
  '5.5': 85.0,
  '6': 83.7,
  '6.5': 82.4,
  '7': 81.1,
  '7.5': 79.9,
  '8': 78.6,
  '8.5': 77.4,
  '9': 76.2,
  '9.5': 75.1,
  '10': 73.9,
  '10.5': 72.3,
  '11': 70.7,
  '11.5': 69.4,
  '12': 68.0,
  '12.5': 66.7,
  '13': 65.3,
};

/** Share of 1RM for `reps` at `rpe`, or null outside the chart. */
export function chartPercent(reps: number, rpe: number): number | null {
  if (reps < 1 || rpe > 10) return null;
  return CHART[String(reps + (10 - rpe))] ?? null;
}

/** Sets logged below this RPE make no estimate (the coach's call). */
export const MIN_ESTIMATE_RPE = 6;

/** Epley: weight × (1 + reps ÷ 30). */
export function epleyKg(kg: number, reps: number): number {
  return kg * (1 + reps / 30);
}

export type E1rmSource = 'tested' | 'rpe' | 'amrap';

export interface E1rm {
  kg: number;
  source: E1rmSource;
}

/**
 * The e1RM a single set supports, in kg, or null when the set can't support one (warm-up, a
 * miss with no rep done, bodyweight-only, submaximal without RPE, or below RPE 6). A missed set's
 * completed reps read as RPE 10 (coach, 2026-12-09). `amrap` says the set was prescribed AMRAP.
 */
export function setE1rm(set: LoggedSet, amrap = false): E1rm | null {
  if (set.load === null || set.reps < 1) return null;
  if (set.tag === 'warm-up' || set.tag === 'last-warm-up') return null;
  const kg = toKg(set.load);
  if (!set.made) {
    // The reps before a failed one were taken to failure: RPE 10, never a tested max.
    const pct = chartPercent(set.reps, 10);
    return pct === null ? null : { kg: (kg * 100) / pct, source: 'rpe' };
  }
  if (set.reps === 1 && (set.tag === 'attempt' || (set.rpe ?? 0) >= 9.5)) {
    return { kg, source: 'tested' };
  }
  if (set.rpe !== undefined && set.rpe < MIN_ESTIMATE_RPE) return null;
  if (set.rpe !== undefined) {
    const pct = chartPercent(set.reps, set.rpe);
    if (pct !== null) return { kg: (kg * 100) / pct, source: 'rpe' };
  }
  if ((amrap || set.rpe === 10) && set.reps <= 10) {
    return { kg: epleyKg(kg, set.reps), source: 'amrap' };
  }
  return null;
}

const TRUST: Record<E1rmSource, number> = { tested: 3, rpe: 2, amrap: 1 };

/** The highest estimate; ties go to the more trusted source. Null when there is none. */
export function bestE1rm(estimates: readonly (E1rm | null)[]): E1rm | null {
  let best: E1rm | null = null;
  for (const e of estimates) {
    if (!e) continue;
    if (!best || e.kg > best.kg || (e.kg === best.kg && TRUST[e.source] > TRUST[best.source])) {
      best = e;
    }
  }
  return best;
}
