/**
 * Rep-time guides on Log (coach, 2026-12-10), each drawn from the athlete's own sets of one
 * exercise and never from anyone else's:
 *
 * - The usual rep time of a single at a load: a straight line through speed (1 / rep time) against
 *   load over the last 12 weeks' singles, moved by how today's earlier singles ran against it.
 * - The RPE a rep time has usually been given: a rising curve through rated sets' times.
 *
 * Speed is compared within one lifter and one exercise, and no max is predicted from it (spec,
 * weekly reports). Tried on the coach's own sets (2026-12-10): the usual time was off by about
 * 0.07 s on squat and bench singles; today's earlier singles cut the deadlift's error from about
 * 0.3 s to 0.15 s; the squat's rep-time RPE was within half a point on 22 of 28 sets, while bench
 * and deadlift had too few rated sets to pass the check in `rpeFromTime`.
 */
import type { Athlete, Session } from './schemas.js';
import { toKg } from './units.js';

export interface Single {
  date: string;
  kg: number;
  repTime: number;
}

/** Singles this many days back draw the usual line. */
export const LINE_DAYS = 84;
/** Rated sets this many days back draw the rep-time RPE curve. */
export const RATED_DAYS = 182;
/** Rated sets needed before a rep-time RPE is shown. */
export const MIN_RATED = 15;
/** Shown only if leaving each set out and guessing it from the rest misses by this or less. */
export const MAX_RPE_MISS = 0.6;

const dayBefore = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
};

/** A near-max single (RPE 9.5 or more, or an attempt): rep time shoots up there, off the line. */
const nearMax = (set: Session['entries'][number]['sets'][number]) =>
  set.tag === 'attempt' || (set.rpe ?? 0) >= 9.5;

/**
 * The athlete's made, timed singles of one exercise in the 12 weeks before `date`, short of a
 * max, oldest first. Stiff knee sleeves change a squat's speed: for a squat pass today's sleeves
 * (`stiff`) and only sessions in the same kind count; pass null for any other exercise.
 */
export function pastSingles(
  sessions: readonly Session[],
  athleteId: string,
  exerciseId: string,
  date: string,
  stiff: boolean | null,
): Single[] {
  const from = dayBefore(date, LINE_DAYS);
  const out: Single[] = [];
  for (const s of sessions) {
    if (s.athleteId !== athleteId || s.date >= date || s.date < from) continue;
    if (stiff !== null && (s.gear?.sleeves === 'stiff') !== stiff) continue;
    for (const e of s.entries) {
      if (e.exerciseId !== exerciseId) continue;
      for (const set of e.sets) {
        if (set.reps !== 1 || !set.made || !set.load || set.repTime === undefined) continue;
        if (nearMax(set)) continue;
        out.push({ date: s.date, kg: toKg(set.load), repTime: set.repTime });
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export interface Rated {
  repTime: number;
  rpe: number;
}

/**
 * The athlete's made sets of one exercise with both an RPE and a rep time, in the 26
 * weeks before `date`. The time is the set's timed rep: for someone who times the first rep, only
 * a single's time says how hard the set was.
 */
export function ratedTimes(
  sessions: readonly Session[],
  athleteId: string,
  exerciseId: string,
  date: string,
  timedRep: Athlete['timedRep'],
): Rated[] {
  const from = dayBefore(date, RATED_DAYS);
  const out: (Rated & { date: string })[] = [];
  for (const s of sessions) {
    if (s.athleteId !== athleteId || s.date >= date || s.date < from) continue;
    for (const e of s.entries) {
      if (e.exerciseId !== exerciseId) continue;
      for (const set of e.sets) {
        if (set.reps < 1 || !set.made) continue;
        if (set.rpe === undefined || set.repTime === undefined) continue;
        if (timedRep === 'first' && set.reps !== 1) continue;
        out.push({ date: s.date, repTime: set.repTime, rpe: set.rpe });
      }
    }
  }
  return out
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ repTime, rpe }) => ({ repTime, rpe }));
}

export interface UsualLine {
  /** Speed lost per kg (below zero). */
  slope: number;
  meanKg: number;
  meanSpeed: number;
  /** How far singles sat from the line, in speed. */
  spread: number;
  loKg: number;
  hiKg: number;
}

/**
 * The line through speed against load: needs 4 singles at 2 or more loads, and speed that falls
 * as the load rises.
 */
export function usualLine(singles: readonly Single[]): UsualLine | null {
  const n = singles.length;
  const loads = singles.map((s) => s.kg);
  if (n < 4 || new Set(loads).size < 2) return null;
  const meanKg = loads.reduce((a, b) => a + b, 0) / n;
  const meanSpeed = singles.reduce((a, s) => a + 1 / s.repTime, 0) / n;
  const sxy = singles.reduce((a, s) => a + (s.kg - meanKg) * (1 / s.repTime - meanSpeed), 0);
  const sxx = singles.reduce((a, s) => a + (s.kg - meanKg) ** 2, 0);
  const slope = sxy / sxx;
  if (!(slope < 0)) return null;
  const sse = singles.reduce(
    (a, s) => a + (1 / s.repTime - (meanSpeed + slope * (s.kg - meanKg))) ** 2,
    0,
  );
  return {
    slope,
    meanKg,
    meanSpeed,
    spread: Math.sqrt(sse / (n - 2)),
    loKg: Math.min(...loads),
    hiKg: Math.max(...loads),
  };
}

export interface Expected {
  /** Seconds a single at this load usually takes, and the range most have fallen in. */
  usual: number;
  low: number;
  high: number;
  /** The same, moved by today's earlier singles; null with none timed yet. */
  today: number | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The rep time to expect for a single at `kg`, or null outside the loads the line covers (up to
 * 5% over the heaviest, 15% under the lightest): past them a straight line stops holding.
 */
export function expectedTime(
  line: UsualLine,
  kg: number,
  earlierToday: readonly { kg: number; repTime: number }[],
): Expected | null {
  if (kg > line.hiKg * 1.05 || kg < line.loKg * 0.85) return null;
  const at = (load: number) => line.meanSpeed + line.slope * (load - line.meanKg);
  const speed = at(kg);
  if (speed - line.spread <= 0) return null;
  const shift =
    earlierToday.length === 0
      ? null
      : earlierToday.reduce((a, s) => a + (1 / s.repTime - at(s.kg)), 0) / earlierToday.length;
  return {
    usual: round2(1 / speed),
    low: round2(1 / (speed + line.spread)),
    high: round2(1 / (speed - line.spread)),
    today: shift === null || speed + shift <= 0 ? null : round2(1 / (speed + shift)),
  };
}

/** Rated sets as a curve that only rises with rep time: the knots of the pooled blocks. */
function risingCurve(rated: readonly Rated[]): { x: number; y: number }[] {
  const sorted = [...rated].sort((a, b) => a.repTime - b.repTime || a.rpe - b.rpe);
  const blocks: { lo: number; hi: number; y: number; w: number }[] = [];
  for (const r of sorted) {
    blocks.push({ lo: r.repTime, hi: r.repTime, y: r.rpe, w: 1 });
    // A slower block rated easier than the one before it: pool the two.
    for (;;) {
      const b = blocks[blocks.length - 1];
      const a = blocks[blocks.length - 2];
      if (!a || !b || a.y <= b.y) break;
      blocks.splice(blocks.length - 2, 2, {
        lo: a.lo,
        hi: b.hi,
        y: (a.y * a.w + b.y * b.w) / (a.w + b.w),
        w: a.w + b.w,
      });
    }
  }
  return blocks.map((b) => ({ x: (b.lo + b.hi) / 2, y: b.y }));
}

function readCurve(curve: readonly { x: number; y: number }[], x: number): number {
  const first = curve[0];
  const last = curve[curve.length - 1];
  if (!first || !last) return Number.NaN;
  if (x <= first.x) return first.y;
  if (x >= last.x) return last.y;
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1];
    const b = curve[i];
    if (a && b && x <= b.x) return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  return last.y;
}

export interface TimeRpe {
  rpe: number;
  low: number;
  high: number;
}

const half = (n: number) => Math.round(n * 2) / 2;

/**
 * The RPE this athlete has usually given a rep time on this exercise, to the half point, or null
 * when their sets can't say: under 15 rated sets, ratings all within a point of each other, or
 * rep time not tracking the ratings (each set left out and guessed from the rest, the guesses
 * missing by more than 0.6 on average). The band is that average miss, at least half a point.
 */
export function rpeFromTime(rated: readonly Rated[], repTime: number): TimeRpe | null {
  if (rated.length < MIN_RATED) return null;
  const rpes = rated.map((r) => r.rpe);
  if (Math.max(...rpes) - Math.min(...rpes) < 1) return null;
  const miss =
    rated.reduce((a, r, i) => {
      const rest = rated.filter((_, j) => j !== i);
      return a + Math.abs(readCurve(risingCurve(rest), r.repTime) - r.rpe);
    }, 0) / rated.length;
  if (miss > MAX_RPE_MISS) return null;
  const rpe = half(readCurve(risingCurve(rated), repTime));
  const band = Math.max(0.5, Math.ceil(miss * 2) / 2);
  return { rpe, low: Math.max(0, rpe - band), high: Math.min(10, rpe + band) };
}
