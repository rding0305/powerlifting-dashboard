/**
 * What Today shows: the athlete's planned day for a date (or the next one), and what they did
 * last time on each exercise.
 */
import type { Unit, Weight } from './commonSchemas.js';
import type {
  Block,
  LoggedSet,
  PlannedDay,
  PlannedLoad,
  Prescription,
  Reps,
  Session,
  SkipReason,
} from './schemas.js';
import { ofSingleText } from './singleLoad.js';
import { stepText } from './stepLoad.js';
import { enteredText } from './units.js';

export interface Rec<T> {
  id: string;
  data: T;
}

export interface PlannedRef {
  blockId: string;
  block: Block;
  day: PlannedDay;
}

const STATUS_ORDER: Record<Block['status'], number> = { active: 0, draft: 1, done: 2 };

/**
 * Blocks that can still be followed: active first, then drafts. Finished blocks are history,
 * included (last) only when looking back at a past day.
 */
function openBlocks(
  blocks: readonly Rec<Block>[],
  athleteId: string,
  includeDone = false,
): Rec<Block>[] {
  return blocks
    .filter((b) => b.data.athleteId === athleteId && (includeDone || b.data.status !== 'done'))
    .sort((a, b) => STATUS_ORDER[a.data.status] - STATUS_ORDER[b.data.status]);
}

/** The planned day on `date`, or null. `includeDone` also looks in finished blocks. */
export function plannedOn(
  blocks: readonly Rec<Block>[],
  athleteId: string,
  date: string,
  { includeDone = false }: { includeDone?: boolean } = {},
): PlannedRef | null {
  for (const b of openBlocks(blocks, athleteId, includeDone)) {
    const day = b.data.days.find((d) => d.date === date);
    if (day) return { blockId: b.id, block: b.data, day };
  }
  return null;
}

/** The first planned day after `date` that isn't skipped, or null. */
export function nextPlanned(
  blocks: readonly Rec<Block>[],
  athleteId: string,
  date: string,
): PlannedRef | null {
  let best: PlannedRef | null = null;
  for (const b of openBlocks(blocks, athleteId)) {
    for (const day of b.data.days) {
      if (
        day.date &&
        !day.skipped &&
        day.date > date &&
        (!best?.day.date || day.date < best.day.date)
      ) {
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

export type DayStatus = 'done' | 'missed' | 'skipped' | 'planned' | 'rest';

/** How each skip reason reads on screen. */
export const SKIP_LABEL: Record<SkipReason, string> = {
  sick: 'Sick',
  pain: 'Pain or injury',
  travel: 'Travel',
  schedule: 'Schedule',
  other: 'Other',
};

/**
 * The Monday-to-Sunday week around `day`: each date logged (any session), skipped (a planned day
 * marked skipped, with nothing logged), missed (a planned day before `today` with nothing
 * logged), planned (today or later) or a rest day.
 */
export function weekStrip(
  blocks: readonly Rec<Block>[],
  sessions: readonly Rec<Session>[],
  athleteId: string,
  day: string,
  today: string,
): { date: string; status: DayStatus }[] {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(d);
    x.setUTCDate(d.getUTCDate() + i);
    const date = x.toISOString().slice(0, 10);
    // The same rules as the day itself: finished blocks only for past days, and a planned day
    // counts as logged by the session logged against it, whatever date that session has.
    const ref = plannedOn(blocks, athleteId, date, { includeDone: date < today });
    const planned = ref !== null;
    const logged =
      (ref !== null && loggedFor(sessions, ref) !== null) ||
      sessions.some((s) => s.data.athleteId === athleteId && s.data.date === date);
    const status: DayStatus = logged
      ? 'done'
      : !planned
        ? 'rest'
        : ref.day.skipped
          ? 'skipped'
          : date < today
            ? 'missed'
            : 'planned';
    return { date, status };
  });
}

export function repsText(r: Reps): string {
  switch (r.kind) {
    case 'fixed':
      return String(r.n);
    case 'range':
      return `${String(r.min)}–${String(r.max)}`;
    case 'amrap':
      return 'AMRAP';
    case 'perSet':
      return r.each.map(String).join(', ');
  }
}

/** "3 × 4", or "9, 8" when each set has its own reps (the count is the list). */
export function setsRepsText(p: Pick<Prescription, 'sets' | 'reps'>): string {
  return p.reps.kind === 'perSet' ? repsText(p.reps) : `${String(p.sets)} × ${repsText(p.reps)}`;
}

/** The planned weight of set `i` (from 0): the one weight, or that set's own; null if none. */
export function plannedWeightAt(load: PlannedLoad, i: number): Weight | null {
  if (load.kind === 'weight') return load.weight;
  if (load.kind !== 'perSet') return null;
  const value = load.each[i];
  return value === undefined ? null : { value, unit: load.unit };
}

/** The heaviest planned weight: the one weight, or the top of a per-set list. */
export function plannedTopWeight(load: PlannedLoad): Weight | null {
  if (load.kind === 'weight') return load.weight;
  if (load.kind !== 'perSet') return null;
  return { value: Math.max(...load.each), unit: load.unit };
}

/** "410, 430, 450", with the unit when it isn't `unit` (or always, when `unit` is null). */
export function perSetLoadText(
  load: Extract<PlannedLoad, { kind: 'perSet' }>,
  unit: Unit | null,
): string {
  const list = load.each.map(String).join(', ');
  return load.unit === unit ? list : `${list} ${load.unit}`;
}

/** "3 × 4 @ 272.5 lb" for a prescription, in the unit it was planned in. */
export function prescriptionText(p: Prescription): string {
  const load =
    p.load.kind === 'weight'
      ? ` @ ${String(p.load.weight.value)} ${p.load.weight.unit}`
      : p.load.kind === 'percent'
        ? ` @ ${String(p.load.percent)}%`
        : p.load.kind === 'perSet'
          ? ` @ ${perSetLoadText(p.load, null)}`
          : p.load.kind === 'step'
            ? ` @ ${stepText(p.load.steps)}`
            : p.load.kind === 'ofSingle'
              ? ` @ ${ofSingleText(p.load)}`
              : '';
  const rpe = p.rpe
    ? ` · RPE ${String(p.rpe.min)}${p.rpe.max !== p.rpe.min ? `–${String(p.rpe.max)}` : ''}`
    : '';
  return `${setsRepsText(p)}${load}${rpe}`;
}

interface SetGroup {
  load: string;
  reps: number;
  made: boolean;
  sets: LoggedSet[];
}

/** Sets in a row with the same load, reps and outcome, in set order. */
function groupSets(sets: readonly LoggedSet[], unit: Unit): SetGroup[] {
  const groups: SetGroup[] = [];
  for (const s of sets) {
    const load = s.load ? enteredText(s.load, unit) : 'BW';
    const last = groups[groups.length - 1];
    if (last?.load === load && last.reps === s.reps && last.made === s.made) last.sets.push(s);
    else groups.push({ load, reps: s.reps, made: s.made, sets: [s] });
  }
  return groups;
}

/**
 * "3 × 4 @ 145 · RPE 7, 7.5, 8", read like the plan. RPE is one number when every set had the
 * same, else each set's ("–" for a set without one). A missed set says so: its reps are the reps
 * done before the miss ("1 × 5 @ 60 + a missed rep"), and a miss with none done reads
 * "1 missed @ 345"; a load entered in the other unit keeps it.
 */
function groupText(g: SetGroup, withTimes: boolean): string {
  const n = String(g.sets.length);
  let text = g.made
    ? `${n} × ${String(g.reps)} @ ${g.load}`
    : g.reps < 1
      ? `${n} missed @ ${g.load}`
      : `${n} × ${String(g.reps)} @ ${g.load} + a missed rep`;
  const rpes = g.sets.map((s) => s.rpe);
  if (rpes.some((r) => r !== undefined)) {
    text += ` · RPE ${
      rpes.every((r) => r === rpes[0])
        ? String(rpes[0])
        : rpes.map((r) => (r === undefined ? '–' : String(r))).join(', ')
    }`;
  }
  if (withTimes) {
    // Every timed set's rep time, in set order (untimed sets are left out).
    const times = g.sets.flatMap((s) => (s.repTime === undefined ? [] : [String(s.repTime)]));
    if (times.length > 0) text += ` · ${times.join(', ')}s`;
  }
  return text;
}

/** ["1 × 1 @ 165 · RPE 7", "3 × 4 @ 145 · RPE 8"]: one line per group, without rep times. */
export function setGroups(sets: readonly LoggedSet[], unit: Unit): string[] {
  return groupSets(sets, unit).map((g) => groupText(g, false));
}

/** One line per group with its rep times: "1 × 1 @ 300 · RPE 8 · 1.2s". */
export function setLines(sets: readonly LoggedSet[], unit: Unit): string[] {
  return groupSets(sets, unit).map((g) => groupText(g, true));
}

/** The lines on one line: "1 × 1 @ 300 · 1.2s; 2 × 4 @ 267.5 · 1.17s". */
export function setsText(sets: readonly LoggedSet[], unit: Unit): string {
  return setLines(sets, unit).join('; ');
}

interface Found {
  date: string;
  week: number | null;
  day: number | null;
  sets: LoggedSet[];
}

/**
 * For planning a block's day: the last working sets of an exercise logged before it. Sessions of
 * this block count from earlier weeks (whatever their date); others count if dated before the
 * day (or, for a day with no date, before the block starts). With `day`, the same day number of
 * this block wins over a later session of another day (an exercise planned on two days a week
 * often runs at two loads). `week` and `day` are set when the sets come from this block.
 */
export function lastLogged(
  sessions: readonly Rec<Session>[],
  block: { id: string; athleteId: string; startDate: string },
  exerciseId: string,
  before: { week: number; day?: number | undefined; date?: string | undefined },
): Found | null {
  const sameDay = (f: Found) => before.day !== undefined && f.day === before.day;
  // The same day number first, then the latest date; on one date, this block's session.
  const better = (a: Found, b: Found) =>
    sameDay(a) !== sameDay(b)
      ? sameDay(a)
      : a.date !== b.date
        ? a.date > b.date
        : a.week !== null && b.week === null;
  let best: Found | null = null;
  for (const s of sessions) {
    if (s.data.athleteId !== block.athleteId) continue;
    const mine = s.data.planned?.blockId === block.id ? s.data.planned : null;
    const earlier = mine ? mine.week < before.week : s.data.date < (before.date ?? block.startDate);
    if (!earlier) continue;
    const sets = s.data.entries
      .filter((e) => e.exerciseId === exerciseId)
      .flatMap((e) => e.sets)
      .filter((x) => x.tag !== 'warm-up');
    if (sets.length === 0) continue;
    const found = { date: s.data.date, week: mine?.week ?? null, day: mine?.day ?? null, sets };
    if (!best || better(found, best)) best = found;
  }
  return best;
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
