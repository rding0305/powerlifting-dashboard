/**
 * What Today shows: the athlete's planned day for a date (or the next one), and what they did
 * last time on each exercise.
 */
import type { Unit } from './commonSchemas.js';
import type { Block, LoggedSet, PlannedDay, Prescription, Reps, Session } from './schemas.js';
import { formatWeight } from './units.js';

export interface Rec<T> {
  id: string;
  data: T;
}

export interface PlannedRef {
  blockId: string;
  block: Block;
  day: PlannedDay;
}

/** Blocks that can still be followed: active first, then drafts. Finished blocks are history. */
function openBlocks(blocks: readonly Rec<Block>[], athleteId: string): Rec<Block>[] {
  return blocks
    .filter((b) => b.data.athleteId === athleteId && b.data.status !== 'done')
    .sort((a, b) => (a.data.status === 'active' ? -1 : 0) - (b.data.status === 'active' ? -1 : 0));
}

/** The planned day on `date`, or null. */
export function plannedOn(
  blocks: readonly Rec<Block>[],
  athleteId: string,
  date: string,
): PlannedRef | null {
  for (const b of openBlocks(blocks, athleteId)) {
    const day = b.data.days.find((d) => d.date === date);
    if (day) return { blockId: b.id, block: b.data, day };
  }
  return null;
}

/** The first planned day after `date`, or null. */
export function nextPlanned(
  blocks: readonly Rec<Block>[],
  athleteId: string,
  date: string,
): PlannedRef | null {
  let best: PlannedRef | null = null;
  for (const b of openBlocks(blocks, athleteId)) {
    for (const day of b.data.days) {
      if (day.date && day.date > date && (!best?.day.date || day.date < best.day.date)) {
        best = { blockId: b.id, block: b.data, day };
      }
    }
  }
  return best;
}

/** The session already logged against a planned day, if any. */
export function loggedFor(sessions: readonly Rec<Session>[], ref: PlannedRef): Rec<Session> | null {
  return (
    sessions.find(
      (s) =>
        s.data.planned?.blockId === ref.blockId &&
        s.data.planned.week === ref.day.week &&
        s.data.planned.day === ref.day.day,
    ) ?? null
  );
}

export function repsText(r: Reps): string {
  return r.kind === 'fixed'
    ? String(r.n)
    : r.kind === 'range'
      ? `${String(r.min)}–${String(r.max)}`
      : 'AMRAP';
}

/** "3 × 4 @ 272.5 lb" for a prescription, in the athlete's unit. */
export function prescriptionText(p: Prescription, unit: Unit): string {
  const load =
    p.load.kind === 'weight'
      ? ` @ ${formatWeight(p.load.weight, unit)}`
      : p.load.kind === 'percent'
        ? ` @ ${String(p.load.percent)}%`
        : '';
  const rpe = p.rpe
    ? ` · RPE ${String(p.rpe.min)}${p.rpe.max !== p.rpe.min ? `–${String(p.rpe.max)}` : ''}`
    : '';
  return `${String(p.sets)} × ${repsText(p.reps)}${load}${rpe}`;
}

/** "267.5 × 4 × 3, 1.17s": sets grouped by load and reps, then the last timed rep. */
export function setsText(sets: readonly LoggedSet[], unit: Unit): string {
  const groups: { load: string; reps: number; count: number }[] = [];
  for (const s of sets) {
    const load = s.load ? formatWeight(s.load, unit).replace(` ${unit}`, '') : 'BW';
    const last = groups[groups.length - 1];
    if (last?.load === load && last.reps === s.reps) last.count += 1;
    else groups.push({ load, reps: s.reps, count: 1 });
  }
  const body = groups
    .map((g) => `${g.load} × ${String(g.reps)}${g.count > 1 ? ` × ${String(g.count)}` : ''}`)
    .join(', ');
  const timed = [...sets].reverse().find((s) => s.repTime !== undefined);
  return timed ? `${body}, ${String(timed.repTime)}s` : body;
}

/** The most recent sets of an exercise before `date` (from any session), or null. */
export function lastTime(
  sessions: readonly Rec<Session>[],
  athleteId: string,
  exerciseId: string,
  date: string,
): { date: string; sets: LoggedSet[] } | null {
  let best: { date: string; sets: LoggedSet[] } | null = null;
  for (const s of sessions) {
    if (s.data.athleteId !== athleteId || s.data.date >= date) continue;
    if (best && s.data.date <= best.date) continue;
    const sets = s.data.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets);
    const working = sets.filter((x) => x.tag !== 'warm-up');
    if (working.length > 0) best = { date: s.data.date, sets: working };
  }
  return best;
}
