/**
 * Accessory progress: which accessories were trained, and per session the best set with an
 * estimated max. Most accessory sets carry no RPE and stop short of failure, so the RPE chart
 * can't read them; Epley on the best set of 10 reps or fewer gives one number per session that
 * folds weight and reps together. It is not a true max: read the trend, not the number.
 */
import type { Unit, Weight } from './commonSchemas.js';
import { epleyKg } from './e1rm.js';
import type { Exercise, LoggedSet, Session } from './schemas.js';
import { isWorkingSet, type Exercises } from './training.js';
import { fromKg, toKg } from './units.js';

/** Sets with more reps than this make no estimate: Epley drifts past 10. */
export const ACCESSORY_MAX_REPS = 10;

const round1 = (n: number) => Math.round(n * 10) / 10;

export interface AccessoryOption {
  id: string;
  name: string;
  /** The last day it was trained. */
  last: string;
  /** Days it was trained. */
  sessions: number;
}

export interface AccessorySession {
  date: string;
  /** The set behind the estimate, else the heaviest (then most reps). Load as entered. */
  top: { load: Weight | null; reps: number };
  /** Epley on the best set of 10 reps or fewer, in the athlete's unit; null when none. */
  estimate: number | null;
  /** Working sets done. */
  sets: number;
}

// A missed set counts when a rep was done before the miss (coach, 2026-12-09).
const counts = (set: LoggedSet) => isWorkingSet(set) && set.reps >= 1;

/** Accessories with a working set, most recently trained first, then by name. */
export function accessoryOptions(
  sessions: readonly Session[],
  exercises: Exercises,
): AccessoryOption[] {
  const seen = new Map<string, { last: string; days: Set<string> }>();
  for (const s of sessions) {
    for (const e of s.entries) {
      if (exercises.get(e.exerciseId)?.role !== 'accessory' || !e.sets.some(counts)) continue;
      const had = seen.get(e.exerciseId) ?? { last: s.date, days: new Set<string>() };
      had.days.add(s.date);
      if (s.date > had.last) had.last = s.date;
      seen.set(e.exerciseId, had);
    }
  }
  return [...seen.entries()]
    .map(([id, v]) => ({
      id,
      name: exercises.get(id)?.name ?? id,
      last: v.last,
      sessions: v.days.size,
    }))
    .sort((a, b) => b.last.localeCompare(a.last) || a.name.localeCompare(b.name));
}

/** One point per session of `exerciseId`, oldest first. */
export function accessoryHistory(
  sessions: readonly Session[],
  exerciseId: string,
  exercises: Exercises,
  unit: Unit,
): AccessorySession[] {
  const exercise: Exercise | undefined = exercises.get(exerciseId);
  const estimates = exercise !== undefined && exercise.loadType !== 'bodyweight';
  const byDate = new Map<string, LoggedSet[]>();
  for (const s of sessions) {
    for (const e of s.entries) {
      if (e.exerciseId !== exerciseId) continue;
      byDate.set(s.date, [...(byDate.get(s.date) ?? []), ...e.sets.filter(counts)]);
    }
  }
  const out: AccessorySession[] = [];
  for (const [date, sets] of byDate) {
    let best: { set: LoggedSet; kg: number } | null = null;
    let heaviest: LoggedSet | null = null;
    const kgOf = (set: LoggedSet) => (set.load ? toKg(set.load) : 0);
    for (const set of sets) {
      if (estimates && set.load && set.reps <= ACCESSORY_MAX_REPS) {
        const kg = epleyKg(toKg(set.load), set.reps);
        if (!best || kg > best.kg) best = { set, kg };
      }
      if (
        !heaviest ||
        kgOf(set) > kgOf(heaviest) ||
        (kgOf(set) === kgOf(heaviest) && set.reps > heaviest.reps)
      ) {
        heaviest = set;
      }
    }
    const top = best?.set ?? heaviest;
    if (!top) continue;
    out.push({
      date,
      top: { load: top.load, reps: top.reps },
      estimate: best ? round1(fromKg(best.kg, unit)) : null,
      sets: sets.length,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
