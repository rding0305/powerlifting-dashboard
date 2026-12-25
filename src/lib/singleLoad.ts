/**
 * A day built around a single (coach, 2026-12-24): a last warm-up, a single at a target RPE, then
 * back-offs at a share of the single actually lifted that day.
 *
 * - `backOffWeight` turns the single into the back-off weight, rounded to 2.5 or 5.
 * - `earlierSingle` finds the single for a day planned without one (Wednesday's bench off
 *   Monday's single).
 * - `suggestSingle` suggests the single from the last warm-up. The RPE chart sets it and rep time
 *   may move it by 5 lb at most: on the coach's own singles RPE alone came much closer than speed
 *   alone. It is only ever a suggestion; the athlete taps to use it.
 */
import type { Unit, Weight } from './commonSchemas.js';
import { addDays } from './days.js';
import { chartPercent, MIN_ESTIMATE_RPE } from './e1rm.js';
import type { PlannedLoad, Prescription, Session, SetTag } from './schemas.js';
import { expectedTime, usualLine, type Rated, type UsualLine } from './speedGuide.js';
import { fromKg, KG_PER_LB, toKg } from './units.js';

export type OfSingleLoad = Extract<PlannedLoad, { kind: 'ofSingle' }>;

/** The most rep time may move a suggested single, either way. */
export const MAX_SPEED_NUDGE_KG = 5 * KG_PER_LB;

/** The coach's starting shares by reps, after an RPE 7 and an RPE 8 single (2026-12-23). */
const SHARES: Readonly<Record<number, readonly [rpe7: number, rpe8: number]>> = {
  2: [90, 87],
  3: [87, 84],
  4: [85, 82],
  5: [83, 80],
  6: [80, 78],
};

/** The coach's usual back-off % for these reps after a single at this RPE; null off the table. */
export function usualShare(singleRpe: number, reps: number): number | null {
  const row = SHARES[reps];
  if (!row) return null;
  return singleRpe === 7 ? row[0] : singleRpe === 8 ? row[1] : null;
}

/** To the nearest `step`; halfway goes down (191.25 is 190 to the nearest 2.5). */
export function roundLoad(value: number, step: number): number {
  return Math.max(0, Math.ceil(value / step - 0.5 - 1e-9) * step);
}

/** The back-off weight for a single, in the unit the single was lifted in. */
export function backOffWeight(single: Weight, load: OfSingleLoad): Weight {
  return {
    value: roundLoad((single.value * load.percent) / 100, load.roundTo),
    unit: single.unit,
  };
}

/** "85% of the single". */
export function ofSingleText(load: OfSingleLoad): string {
  return `${String(load.percent)}% of the single`;
}

interface SetLike {
  load: Weight | null;
  reps: number | null;
  tag: SetTag;
  made: boolean;
}

/** Whether a set with this tag can be the day's single: not a warm-up, nor a heavy back-off. */
export const singleTag = (tag: SetTag) =>
  tag !== 'warm-up' && tag !== 'last-warm-up' && tag !== 'back-off';

/** The last single made among sets in order (warm-ups and back-offs don't count), or null. */
export function lastSingle(sets: readonly SetLike[]): Weight | null {
  return sets.findLast((s) => s.made && s.reps === 1 && s.load && singleTag(s.tag))?.load ?? null;
}

/** How far back a day planned without its own single looks for one. */
const EARLIER_SINGLE_DAYS = 7;

/** A single from an earlier day; `missed-earlier` when the newest try at one was missed. */
export type EarlierSingle = (Weight & { date: string }) | 'missed-earlier' | null;

/**
 * The single a line counts from when its day has none planned above it: the newest one of that
 * exercise the athlete made in the 7 days before `on.date`. Null when the day plans its own
 * single (one skipped or taken off that day isn't replaced), or there is none.
 */
export function earlierSingle(
  lineId: string,
  items: readonly Prescription[],
  sessions: readonly Session[],
  on: { athleteId: string; date: string },
): EarlierSingle {
  const at = items.findIndex((p) => p.id === lineId);
  const line = items[at];
  if (!line) return null;
  const isSingle = (p: Prescription) =>
    p.exerciseId === line.exerciseId &&
    singleTag(p.tag) &&
    (p.reps.kind === 'fixed'
      ? p.reps.n === 1
      : p.reps.kind === 'perSet' && p.reps.each.includes(1));
  if (items.slice(0, at).some(isSingle)) return null;

  const since = addDays(on.date, -EARLIER_SINGLE_DAYS);
  const recent = sessions
    .filter((s) => s.athleteId === on.athleteId && s.date >= since && s.date < on.date)
    .sort((a, b) => b.date.localeCompare(a.date));
  for (const s of recent) {
    const sets = s.entries.filter((e) => e.exerciseId === line.exerciseId).flatMap((e) => e.sets);
    const made = lastSingle(sets);
    if (made) return { ...made, date: s.date };
    // A missed single is 0 reps.
    if (sets.some((x) => !x.made && x.reps === 0 && singleTag(x.tag))) return 'missed-earlier';
  }
  return null;
}

/** The RPE a planned single aims for: the middle of its range, to the half point below. */
export function targetRpe(p: Pick<Prescription, 'rpe'>): number | null {
  return p.rpe ? Math.floor(p.rpe.min + p.rpe.max) / 2 : null;
}

export interface SuggestedSingle {
  weight: Weight;
  /** Seconds it should take, from today's last warm-up; null when the athlete's sets can't say. */
  seconds: number | null;
  /** Which way rep time moved the weight from what RPE alone gave. */
  speed: 'up' | 'down' | null;
}

/**
 * The single to try after a last warm-up single, or null when its RPE is under 6 or off the
 * chart. `line` is the athlete's usual speed against load and `rated` their rated singles of this
 * exercise; without a rep time or enough of either, RPE alone decides.
 */
export function suggestSingle(
  warmUp: { weight: Weight; rpe: number; repTime: number | null },
  target: number,
  line: UsualLine | null,
  rated: readonly Rated[],
): SuggestedSingle | null {
  const from = chartPercent(1, warmUp.rpe);
  const to = chartPercent(1, target);
  if (warmUp.rpe < MIN_ESTIMATE_RPE || from === null || to === null) return null;
  const kg = toKg(warmUp.weight);
  const byRpe = (kg * to) / from;
  const repTime = warmUp.repTime !== null && warmUp.repTime > 0 ? warmUp.repTime : null;

  let nudge = 0;
  // The same straight-line fit, of speed against RPE instead of load.
  const effort = usualLine(
    rated
      .filter((r) => r.rpe >= MIN_ESTIMATE_RPE)
      .map((r) => ({ date: '', kg: r.rpe, repTime: r.repTime })),
  );
  if (repTime !== null && line && effort) {
    const targetSpeed = effort.meanSpeed + effort.slope * (target - effort.meanKg);
    const bySpeed = kg + (targetSpeed - 1 / repTime) / line.slope;
    nudge = Math.min(MAX_SPEED_NUDGE_KG, Math.max(-MAX_SPEED_NUDGE_KG, bySpeed - byRpe));
  }

  const unit: Unit = warmUp.weight.unit;
  const rounded = (x: number) => roundLoad(fromKg(x, unit), 2.5);
  const weight = { value: rounded(byRpe + nudge), unit };
  const moved = weight.value - rounded(byRpe);
  const expected =
    line && repTime !== null ? expectedTime(line, toKg(weight), [{ kg, repTime }]) : null;
  return {
    weight,
    seconds: expected?.today ?? null,
    speed: moved > 0 ? 'up' : moved < 0 ? 'down' : null,
  };
}
