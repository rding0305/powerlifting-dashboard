/**
 * Training maths for Progress and the report facts: volume, the intensity guide, RPE and rep-time
 * drift, and compliance with the plan. Pure functions over stored records; weights in kg.
 */
import type { Weight } from './commonSchemas.js';
import { weekStart } from './days.js';
import type {
  Block,
  Exercise,
  Lift,
  LoggedSet,
  Muscle,
  PlannedLoad,
  Prescription,
  Session,
  SkipReason,
} from './schemas.js';
import { backOffWeight, earlierSingle, lastSingle, singleTag } from './singleLoad.js';
import { heaviestWorking } from './stepLoad.js';
import { toKg } from './units.js';

/** Rep-time differences below this are frame-stepping noise (one frame at 30 fps ≈ 0.033 s). */
export const REP_TIME_NOISE_S = 0.05;
/** Within a session, how much slower than the first set counts as slower (coach, 2026-12-02). */
export const SLOWER_SET_S = { squat: 0.075, other: REP_TIME_NOISE_S };
/** Loads within this share count as "the same load" when comparing weeks. */
export const SAME_LOAD_SHARE = 0.025;

export type Exercises = ReadonlyMap<string, Exercise>;

export function isWorkingSet(set: LoggedSet): boolean {
  return set.tag !== 'warm-up' && set.tag !== 'last-warm-up';
}

/** The competition lift an exercise counts toward, or null for accessories. */
export function liftOf(exercise: Exercise | undefined): Lift | null {
  return exercise?.lift ?? null;
}

/** The philosophy's starting guide: 80% minus 2% per rep (a double ≈ 76%). */
export function intensityGuidePercent(reps: number): number {
  return 80 - 2 * reps;
}

/** A set's load as a % of the lift's e1RM, or null without a load or e1RM. */
export function setPercentOfE1rm(set: LoggedSet, e1rmKg: number | null): number | null {
  if (set.load === null || e1rmKg === null || e1rmKg <= 0) return null;
  return (toKg(set.load) / e1rmKg) * 100;
}

export interface Volume {
  /** Working sets and tonnage (kg × reps, made sets) per competition lift, variations included. */
  lifts: Record<Lift, { sets: number; tonnageKg: number }>;
  /** Working sets per muscle: primary muscles count 1, secondary 0.5. */
  muscles: Partial<Record<Muscle, number>>;
  /** Working sets on accessories (no competition lift). */
  accessorySets: number;
}

/** Volume over sessions dated within [from, to]. */
export function volume(
  sessions: readonly Session[],
  exercises: Exercises,
  from: string,
  to: string,
): Volume {
  const out: Volume = {
    lifts: {
      squat: { sets: 0, tonnageKg: 0 },
      bench: { sets: 0, tonnageKg: 0 },
      deadlift: { sets: 0, tonnageKg: 0 },
    },
    muscles: {},
    accessorySets: 0,
  };
  for (const s of sessions) {
    if (s.date < from || s.date > to) continue;
    for (const entry of s.entries) {
      const exercise = exercises.get(entry.exerciseId);
      const lift = liftOf(exercise);
      for (const set of entry.sets) {
        if (!isWorkingSet(set)) continue;
        if (lift) {
          out.lifts[lift].sets += 1;
          // Reps are reps done, so a missed set adds the reps before the miss.
          if (set.load) out.lifts[lift].tonnageKg += toKg(set.load) * set.reps;
        } else {
          out.accessorySets += 1;
        }
        for (const m of exercise?.primary ?? []) out.muscles[m] = (out.muscles[m] ?? 0) + 1;
        for (const m of exercise?.secondary ?? []) out.muscles[m] = (out.muscles[m] ?? 0) + 0.5;
      }
    }
  }
  return out;
}

export interface SessionClimb {
  exerciseId: string;
  loadKg: number;
  reps: number;
  sets: number;
  /** Last set's RPE minus the first's, when both have RPE. */
  rpeClimb: number | null;
  /** Last set's rep time minus the first's (seconds), when both are timed. */
  repTimeClimb: number | null;
  /** RPE up by 1 or more, or two sets in a row slower than the first by the line for the lift. */
  fatigued: boolean;
}

const sameLoadKey = (kg: number) => Math.round(kg * 4) / 4;

/**
 * Within one session, for each exercise and each weight × reps done for 2+ sets: how much RPE and
 * rep time climbed from the first set to the last.
 */
export function sessionClimbs(session: Session, exercises: Exercises): SessionClimb[] {
  const out: SessionClimb[] = [];
  for (const entry of session.entries) {
    const squat = liftOf(exercises.get(entry.exerciseId)) === 'squat';
    const line = squat ? SLOWER_SET_S.squat : SLOWER_SET_S.other;
    const groups = new Map<string, LoggedSet[]>();
    for (const set of entry.sets) {
      if (!isWorkingSet(set) || set.load === null) continue;
      const key = `${String(sameLoadKey(toKg(set.load)))}x${String(set.reps)}`;
      groups.set(key, [...(groups.get(key) ?? []), set]);
    }
    for (const sets of groups.values()) {
      const first = sets[0];
      const last = sets[sets.length - 1];
      if (!first?.load || !last || sets.length < 2) continue;
      const rpeClimb =
        first.rpe !== undefined && last.rpe !== undefined ? last.rpe - first.rpe : null;
      const slowerBy = (set: LoggedSet) =>
        first.repTime !== undefined && set.repTime !== undefined
          ? Math.round((set.repTime - first.repTime) * 1000) / 1000
          : null;
      const repTimeClimb = slowerBy(last);
      const slow = sets.map((set) => (slowerBy(set) ?? 0) >= line);
      // One slow set alone can be noise: the next set has to be slow too.
      const slowTwice = slow.some((isSlow, i) => isSlow && slow[i + 1] === true);
      out.push({
        exerciseId: entry.exerciseId,
        loadKg: toKg(first.load),
        reps: first.reps,
        sets: sets.length,
        rpeClimb,
        repTimeClimb,
        fatigued: (rpeClimb ?? 0) >= 1 || slowTwice,
      });
    }
  }
  return out;
}

export interface DriftPoint {
  week: string;
  /** Average RPE and rep time of working sets at the reference load that week. */
  rpe: number | null;
  repTime: number | null;
}

export interface Drift {
  loadKg: number;
  reps: number;
  points: DriftPoint[];
  /** Last week minus first week, only when both weeks have the measure. */
  rpeChange: number | null;
  repTimeChange: number | null;
}

/**
 * The planned load in kg: the one weight, the average of a per-set list, or the share of the
 * `single` it counts from; null if none.
 */
function plannedKg(load: PlannedLoad, single: Weight | null): number | null {
  if (load.kind === 'weight') return toKg(load.weight);
  if (load.kind === 'ofSingle') return single ? toKg(backOffWeight(single, load)) : null;
  if (load.kind !== 'perSet') return null;
  return mean(load.each.map((value) => toKg({ value, unit: load.unit })));
}

/**
 * The single a line counts from: the last one of its exercise made before the line's own sets,
 * or, on a day planned without one, the week's earlier one. Null if none.
 */
function singleBefore(
  p: Prescription,
  items: readonly Prescription[],
  daySessions: readonly Session[],
  sessions: readonly Session[],
): Weight | null {
  const s = daySessions.find((x) => x.entries.some((e) => e.prescriptionId === p.id));
  if (!s) return null;
  const at = s.entries.findIndex((e) => e.prescriptionId === p.id);
  const above = s.entries
    .slice(0, at)
    .filter((e) => e.exerciseId === p.exerciseId)
    .flatMap((e) => e.sets);
  const made = lastSingle(above);
  // A single tried and missed that day (0 reps) isn't replaced by an earlier one.
  if (made || above.some((x) => !x.made && x.reps === 0 && singleTag(x.tag))) return made;
  const earlier = earlierSingle(p.id, items, sessions, s);
  return earlier === 'missed-earlier' ? null : earlier;
}

const mean = (xs: readonly number[]) =>
  xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * Week-by-week RPE and rep time for one exercise at each load done in 2+ weeks (same reps, load
 * within 2.5%). Weeks start Monday. Only references seen in at least two weeks are returned.
 */
export function drift(sessions: readonly Session[], exerciseId: string): Drift[] {
  interface Bucket {
    loadKg: number;
    reps: number;
    weeks: Map<string, { rpe: number[]; repTime: number[] }>;
  }
  const buckets: Bucket[] = [];
  const ordered = [...sessions].sort((a, b) => a.date.localeCompare(b.date));
  for (const s of ordered) {
    const week = weekStart(s.date);
    for (const entry of s.entries) {
      if (entry.exerciseId !== exerciseId) continue;
      for (const set of entry.sets) {
        if (!isWorkingSet(set) || set.load === null || !set.made) continue;
        const kg = toKg(set.load);
        let bucket = buckets.find(
          (b) => b.reps === set.reps && Math.abs(b.loadKg - kg) <= b.loadKg * SAME_LOAD_SHARE,
        );
        if (!bucket) {
          bucket = { loadKg: kg, reps: set.reps, weeks: new Map() };
          buckets.push(bucket);
        }
        const w = bucket.weeks.get(week) ?? { rpe: [], repTime: [] };
        if (set.rpe !== undefined) w.rpe.push(set.rpe);
        if (set.repTime !== undefined) w.repTime.push(set.repTime);
        bucket.weeks.set(week, w);
      }
    }
  }
  return buckets
    .filter((b) => b.weeks.size >= 2)
    .map((b) => {
      const points = [...b.weeks.entries()]
        .sort(([a], [c]) => a.localeCompare(c))
        .map(([week, w]) => ({ week, rpe: mean(w.rpe), repTime: mean(w.repTime) }));
      const first = points[0];
      const last = points[points.length - 1];
      const change = (pick: (p: DriftPoint) => number | null) => {
        const a = first ? pick(first) : null;
        const z = last ? pick(last) : null;
        return a === null || z === null ? null : Math.round((z - a) * 1000) / 1000;
      };
      return {
        loadKg: b.loadKg,
        reps: b.reps,
        points,
        rpeChange: change((p) => p.rpe),
        repTimeChange: change((p) => p.repTime),
      };
    });
}

export interface PrescriptionCompliance {
  prescriptionId: string;
  exerciseId: string;
  plannedSets: number;
  loggedSets: number;
  /** Mean logged load minus the planned weight (kg), when the plan named a weight. */
  loadDiffKg: number | null;
  /**
   * For a line planned as steps from last time, once logged: the steps planned, the heaviest
   * working set of the session before (kg) and of this one. Null for other lines, or when there
   * was no earlier weight to step from.
   */
  step: { planned: number; fromKg: number; toKg: number } | null;
  /** The exercise done instead (swapped in Log), if any, and its working sets. */
  swappedFor: string | null;
  swappedSets: number;
}

export interface WeekCompliance {
  week: number;
  plannedDays: number;
  loggedDays: number;
  /** Planned days (by day number) with no session linked to them and not skipped. */
  missedDays: number[];
  /** Planned days marked skipped (by day number, with the reason) and not logged after all. */
  skippedDays: { day: number; reason: SkipReason; note: string | null }[];
  prescriptions: PrescriptionCompliance[];
}

export interface DaysCompliance {
  plannedDays: number;
  loggedDays: number;
  /** Planned days with no session linked to them and not skipped. */
  missedDays: { week: number; day: number; date: string | null }[];
  /** Planned days marked skipped, with no session linked to them after all. */
  skippedDays: {
    week: number;
    day: number;
    date: string | null;
    reason: SkipReason;
    note: string | null;
  }[];
  prescriptions: (PrescriptionCompliance & { week: number; day: number })[];
}

/**
 * How a set of a block's planned days was followed, from the sessions linked to them (whatever
 * date the session has: a day done late still counts).
 */
export function daysCompliance(
  blockId: string,
  days: Block['days'],
  sessions: readonly Session[],
): DaysCompliance {
  const linkedTo = (d: Block['days'][number]) =>
    sessions.filter(
      (s) => s.planned?.blockId === blockId && s.planned.week === d.week && s.planned.day === d.day,
    );
  const prescriptions: DaysCompliance['prescriptions'] = [];
  const missed: DaysCompliance['missedDays'] = [];
  const skipped: DaysCompliance['skippedDays'] = [];
  let loggedDays = 0;
  /** What a "steps from last time" line was planned from, and what was logged for it. */
  const stepDone = (
    planned: number,
    exerciseId: string,
    logged: readonly LoggedSet[],
    done: Session | undefined,
  ): PrescriptionCompliance['step'] => {
    const to = heaviestWorking(logged);
    if (!to || !done) return null;
    let before: Session | null = null;
    for (const s of sessions) {
      if (s.athleteId !== done.athleteId || s.date >= done.date) continue;
      if (before && s.date <= before.date) continue;
      if (s.entries.some((e) => e.exerciseId === exerciseId && heaviestWorking(e.sets))) before = s;
    }
    const from = before
      ? heaviestWorking(
          before.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets),
        )
      : null;
    return from ? { planned, fromKg: toKg(from), toKg: toKg(to) } : null;
  };
  for (const day of days) {
    const daySessions = linkedTo(day);
    if (daySessions.length > 0) loggedDays += 1;
    else if (day.skipped)
      skipped.push({
        week: day.week,
        day: day.day,
        date: day.date ?? null,
        reason: day.skipped.reason,
        note: day.skipped.note ?? null,
      });
    else missed.push({ week: day.week, day: day.day, date: day.date ?? null });
    // A day skipped on purpose (and not done after all) has no sets that were done short.
    if (daySessions.length === 0 && day.skipped) continue;
    for (const p of day.items) {
      // A planned warm-up is done by its warm-up sets; other lines count working sets only.
      const warmUpLine = p.tag === 'warm-up' || p.tag === 'last-warm-up';
      const counts = (s: LoggedSet) => warmUpLine || isWorkingSet(s);
      const sets = daySessions
        .flatMap((s) => s.entries)
        // A swap whose plan line was since changed to that exercise follows the plan.
        .filter(
          (e) =>
            e.prescriptionId === p.id || (e.replaces === p.id && e.exerciseId === p.exerciseId),
        )
        .flatMap((e) => e.sets)
        .filter(counts);
      const swaps = daySessions
        .flatMap((s) => s.entries)
        .filter((e) => e.replaces === p.id && e.exerciseId !== p.exerciseId);
      const loads = sets.flatMap((s) => (s.load ? [toKg(s.load)] : []));
      const avg = mean(loads);
      prescriptions.push({
        week: day.week,
        day: day.day,
        prescriptionId: p.id,
        exerciseId: p.exerciseId,
        plannedSets: p.sets,
        loggedSets: sets.length,
        loadDiffKg: (() => {
          const planned = plannedKg(p.load, singleBefore(p, day.items, daySessions, sessions));
          return planned !== null && avg !== null ? Math.round((avg - planned) * 100) / 100 : null;
        })(),
        step:
          p.load.kind === 'step'
            ? stepDone(
                p.load.steps,
                p.exerciseId,
                sets,
                [...daySessions].sort((a, b) => a.date.localeCompare(b.date))[0],
              )
            : null,
        swappedFor: swaps[0]?.exerciseId ?? null,
        swappedSets: swaps.flatMap((e) => e.sets).filter(counts).length,
      });
    }
  }
  return {
    plannedDays: days.length,
    loggedDays,
    missedDays: missed,
    skippedDays: skipped,
    prescriptions,
  };
}

/** How one week of a block was followed, from sessions linked to its planned days. */
export function weekCompliance(
  blockId: string,
  block: Block,
  week: number,
  sessions: readonly Session[],
): WeekCompliance {
  const c = daysCompliance(
    blockId,
    block.days.filter((d) => d.week === week),
    sessions,
  );
  return {
    ...c,
    week,
    missedDays: c.missedDays.map((d) => d.day),
    skippedDays: c.skippedDays.map((d) => ({ day: d.day, reason: d.reason, note: d.note })),
  };
}
