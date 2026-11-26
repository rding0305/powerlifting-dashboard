/**
 * Progress → Lifts: week-by-week numbers for one athlete. e1RM comes from the competition lifts
 * only (a variation's max is a different number); sets count variations toward their lift.
 */
import type { Unit } from './commonSchemas.js';
import { addDays, weekStart } from './days.js';
import { bestE1rm, setE1rm, type E1rm } from './e1rm.js';
import {
  LIFTS,
  type Block,
  type Exercise,
  type Lift,
  type Muscle,
  type Session,
} from './schemas.js';
import { blockEnd } from './planEdit.js';
import { drift, volume, type Drift, type Exercises } from './training.js';
import { fromKg } from './units.js';

export interface Rec<T> {
  id: string;
  data: T;
}

/** Every Monday from the week of `from` to the week of `to`. */
export function weeksBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let w = weekStart(from); w <= to; w = addDays(w, 7)) out.push(w);
  return out;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export interface LiftWeeks {
  weeks: string[];
  /** Best e1RM that week in `unit`, or null when no set supported one. */
  e1rm: Record<Lift, (number | null)[]>;
  /** The best tested single that week (an attempt or a single at RPE 9.5+), or null. */
  tested: Record<Lift, (number | null)[]>;
  /** Working sets that week, variations included. */
  sets: Record<Lift, number[]>;
}

const perLift = <T>(make: () => T): Record<Lift, T> => ({
  squat: make(),
  bench: make(),
  deadlift: make(),
});

/** Ids of every prescription written as AMRAP, so a set logged against one can make an e1RM. */
export function amrapIds(blocks: readonly Rec<Block>[]): Set<string> {
  return new Set(
    blocks.flatMap((b) =>
      b.data.days.flatMap((d) => d.items.filter((p) => p.reps.kind === 'amrap').map((p) => p.id)),
    ),
  );
}

/** The e1RM estimates a session's sets of one competition lift support. */
export function liftEstimates(
  s: Session,
  exercises: Exercises,
  lift: Lift,
  amrap: ReadonlySet<string>,
): (E1rm | null)[] {
  return s.entries.flatMap((entry) => {
    const ex = exercises.get(entry.exerciseId);
    if (ex?.role !== 'competition' || ex.lift !== lift) return [];
    const isAmrap = entry.prescriptionId !== undefined && amrap.has(entry.prescriptionId);
    return entry.sets.map((set) => setE1rm(set, isAmrap));
  });
}

/** Weekly e1RM, tested singles and working sets per lift, for weeks touching [from, to]. */
export function liftWeeks(
  sessions: readonly Session[],
  exercises: Exercises,
  from: string,
  to: string,
  unit: Unit,
  amrap: ReadonlySet<string> = new Set(),
): LiftWeeks {
  const weeks = weeksBetween(from, to);
  const out: LiftWeeks = {
    weeks,
    e1rm: perLift(() => []),
    tested: perLift(() => []),
    sets: perLift(() => []),
  };
  for (const week of weeks) {
    const end = addDays(week, 6);
    const inWeek = sessions.filter((s) => s.date >= week && s.date <= end);
    const v = volume(inWeek, exercises, week, end);
    for (const lift of LIFTS) {
      const estimates = inWeek.flatMap((s) => liftEstimates(s, exercises, lift, amrap));
      const best = bestE1rm(estimates);
      const tested = bestE1rm(estimates.filter((e) => e?.source === 'tested'));
      out.e1rm[lift].push(best ? round1(fromKg(best.kg, unit)) : null);
      out.tested[lift].push(tested ? round1(fromKg(tested.kg, unit)) : null);
      out.sets[lift].push(v.lifts[lift].sets);
    }
  }
  return out;
}

export interface MuscleRow {
  muscle: Muscle;
  thisWeek: number;
  /** Average of the four weeks before, or null with no earlier sessions at all. */
  average: number | null;
}

/** Working sets per muscle in the week starting `week`, against the four weeks before it. */
export function muscleWeek(
  sessions: readonly Session[],
  exercises: Exercises,
  week: string,
): MuscleRow[] {
  const now = volume(sessions, exercises, week, addDays(week, 6)).muscles;
  const before = volume(sessions, exercises, addDays(week, -28), addDays(week, -1)).muscles;
  const hasHistory = sessions.some((s) => s.date < week && s.date >= addDays(week, -28));
  const muscles = new Set([...Object.keys(now), ...Object.keys(before)] as Muscle[]);
  return [...muscles]
    .map((muscle) => ({
      muscle,
      thisWeek: now[muscle] ?? 0,
      average: hasHistory ? round1((before[muscle] ?? 0) / 4) : null,
    }))
    .sort((a, b) => b.thisWeek - a.thisWeek || (b.average ?? 0) - (a.average ?? 0));
}

export interface BlockBest {
  blockId: string;
  name: string;
  startDate: string;
  best: Record<Lift, { value: number; source: E1rm['source'] } | null>;
}

/**
 * Best e1RM per lift in each block, newest block first: from the sessions logged against it, and
 * unplanned sessions dated within it.
 */
export function blockBests(
  blocks: readonly Rec<Block>[],
  sessions: readonly Session[],
  exercises: Exercises,
  unit: Unit,
  amrap: ReadonlySet<string> = new Set(),
): BlockBest[] {
  return blocks
    .flatMap((b) => {
      const end = blockEnd(b.data);
      const linked = sessions.filter(
        (s) =>
          s.planned?.blockId === b.id ||
          (s.planned === undefined && s.date >= b.data.startDate && s.date < end),
      );
      if (linked.length === 0) return [];
      const best = perLift<BlockBest['best'][Lift]>(() => null);
      for (const lift of LIFTS) {
        const e = bestE1rm(linked.flatMap((s) => liftEstimates(s, exercises, lift, amrap)));
        best[lift] = e ? { value: round1(fromKg(e.kg, unit)), source: e.source } : null;
      }
      return [{ blockId: b.id, name: b.data.name, startDate: b.data.startDate, best }];
    })
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
}

export interface LiftDrift extends Drift {
  lift: Lift;
  exerciseName: string;
}

/**
 * For each competition lift, the load and reps repeated in the most weeks within the last
 * `weeks` weeks to `to`, with its RPE and rep-time change. Null where nothing repeats.
 */
export function liftDrift(
  sessions: readonly Session[],
  exercises: ReadonlyMap<string, Exercise>,
  to: string,
  weeks = 8,
): Record<Lift, LiftDrift | null> {
  const from = addDays(weekStart(to), -7 * (weeks - 1));
  const recent = sessions.filter((s) => s.date >= from && s.date <= to);
  const out = perLift<LiftDrift | null>(() => null);
  for (const [id, ex] of exercises) {
    if (ex.role !== 'competition' || !ex.lift) continue;
    const lift = ex.lift;
    for (const d of drift(recent, id)) {
      const current = out[lift];
      if (!current || d.points.length > current.points.length) {
        out[lift] = { ...d, lift, exerciseName: ex.name };
      }
    }
  }
  return out;
}
