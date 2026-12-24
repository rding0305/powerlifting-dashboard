/**
 * Read-first views of a block: the days grid (weeks across, days down, each day's main work and
 * whether it was logged) and the lift rows (each main lift and variation across the weeks, what
 * was done where it was logged, else what is planned), and the accessory rows (each day's
 * accessories across the weeks, every logged set, like a training sheet).
 */
import type { Unit } from './commonSchemas.js';
import type { Block, Exercise, LoggedSet, PlannedDay, Prescription, Session } from './schemas.js';
import { ofSingleText } from './singleLoad.js';
import { stepText } from './stepLoad.js';
import { perSetLoadText, plannedTopWeight, setGroups, setsRepsText, type Rec } from './today.js';
import { enteredText, fromKg, toKg } from './units.js';

export type CellStatus = 'done' | 'skipped' | 'missed' | 'next' | 'planned';

export interface DayCell {
  week: number;
  day: number;
  date: string | null;
  status: CellStatus;
  sessionId: string | null;
  /** The day's first main lift (squat, bench, deadlift or a variation), else its first item. */
  exercise: string | null;
  lines: string[];
  /** Items not shown. */
  more: number;
}

const round = (n: number) => Math.round(n * 4) / 4;
const inUnit = (w: { value: number; unit: Unit }, unit: Unit) => round(fromKg(toKg(w), unit));

/** "6 × 2", "2 × 8–12", "3 × max" or "9, 8" (each set's own reps). */
function setsReps(p: Prescription): string {
  return p.reps.kind === 'amrap' ? `${String(p.sets)} × max` : setsRepsText(p);
}

/** "8" or "7–8". */
const rpeText = (rpe: NonNullable<Prescription['rpe']>) =>
  rpe.min === rpe.max ? String(rpe.min) : `${String(rpe.min)}–${String(rpe.max)}`;

/** "1 @ 305", "1 @ RPE 8", "6 × 2 @ 270", "4 singles, work up", "2 × 8" or "9, 8 @ 60". */
function compact(p: Prescription, unit: Unit): string {
  const load =
    p.load.kind === 'weight'
      ? ` @ ${enteredText(p.load.weight, unit)}`
      : p.load.kind === 'perSet'
        ? ` @ ${perSetLoadText(p.load, unit)}`
        : p.load.kind === 'step'
          ? ` @ ${stepText(p.load.steps)}`
          : p.load.kind === 'ofSingle'
            ? ` @ ${ofSingleText(p.load)}`
            : '';
  if (
    p.reps.kind === 'fixed' &&
    p.reps.n === 1 &&
    (p.load.kind === 'open' || p.load.kind === 'percent') &&
    p.sets > 1
  ) {
    return `${String(p.sets)} singles, work up`;
  }
  // A single to work up to has only its RPE to go by.
  const target = load === '' && p.rpe ? ` @ RPE ${rpeText(p.rpe)}` : '';
  return p.sets === 1 && p.reps.kind === 'fixed' && p.reps.n === 1
    ? `1${load}${target}`
    : `${setsReps(p)}${load}`;
}

const sessionFor = (sessions: readonly Rec<Session>[], blockId: string, d: PlannedDay) =>
  sessions.find(
    (s) =>
      s.data.planned?.blockId === blockId &&
      s.data.planned.week === d.week &&
      s.data.planned.day === d.day,
  ) ?? null;

export function dayGrid(
  blockId: string,
  block: Block,
  sessions: readonly Rec<Session>[],
  exercises: ReadonlyMap<string, Exercise>,
  unit: Unit,
  today: string,
): { weeks: number[]; dayNumbers: number[]; cells: Map<string, DayCell> } {
  const weeks = Array.from({ length: block.weeks }, (_, i) => i + 1);
  const dayNumbers = [...new Set(block.days.map((d) => d.day))].sort((a, b) => a - b);
  const cells = new Map<string, DayCell>();
  const ordered = [...block.days].sort((a, b) => a.week - b.week || a.day - b.day);
  let nextTaken = false;
  for (const d of ordered) {
    const logged = sessionFor(sessions, blockId, d);
    const mainId =
      d.items.find((p) => exercises.get(p.exerciseId)?.lift !== undefined)?.exerciseId ??
      d.items[0]?.exerciseId;
    const shown = d.items.filter((p) => p.exerciseId === mainId);
    let status: CellStatus;
    if (logged) status = 'done';
    else if (d.skipped) status = 'skipped';
    else if (d.date && d.date < today) status = 'missed';
    else if (!nextTaken && (!d.date || d.date >= today)) {
      status = 'next';
      nextTaken = true;
    } else status = 'planned';
    cells.set(`${String(d.week)}-${String(d.day)}`, {
      week: d.week,
      day: d.day,
      date: d.date ?? null,
      status,
      sessionId: logged?.id ?? null,
      exercise: mainId ? (exercises.get(mainId)?.name ?? null) : null,
      lines: shown.map((p) => compact(p, unit)),
      more: d.items.length - shown.length,
    });
  }
  return { weeks, dayNumbers, cells };
}

export interface LiftCell {
  week: number;
  load: number | null;
  /** "6 × 2" for work sets; "ladder", "RPE 7" or "1.17 s" for a top single; "" when nothing. */
  detail: string;
  planned: boolean;
  /** Load change from the week before ("+5"), or null. */
  change: string | null;
}

export interface LiftRow {
  key: string;
  label: string;
  group: 'top' | 'work';
  cells: LiftCell[];
}

const LIFT_ORDER = { squat: 0, bench: 1, deadlift: 2 } as const;
const isTop = (p: Prescription) =>
  p.tag === 'top' ||
  (p.reps.kind === 'fixed' &&
    p.reps.n === 1 &&
    p.load.kind !== 'weight' &&
    p.load.kind !== 'ofSingle');

/** "4 × 3", grouping logged sets by the most common reps. */
function doneText(sets: readonly LoggedSet[]): string {
  const reps = sets.map((s) => s.reps);
  const common = reps.sort(
    (a, b) => reps.filter((x) => x === b).length - reps.filter((x) => x === a).length,
  )[0];
  return `${String(sets.length)} × ${String(common ?? 0)}`;
}

export function liftRows(
  blockId: string,
  block: Block,
  sessions: readonly Rec<Session>[],
  exercises: ReadonlyMap<string, Exercise>,
  unit: Unit,
): LiftRow[] {
  const rows = new Map<string, LiftRow & { lift: number; competition: boolean }>();
  const days = [...block.days].sort((a, b) => a.week - b.week || a.day - b.day);
  for (const d of days) {
    const logged = sessionFor(sessions, blockId, d);
    for (const p of d.items) {
      const e = exercises.get(p.exerciseId);
      // A planned warm-up is neither the top single nor the work.
      if (!e?.lift || p.tag === 'warm-up' || p.tag === 'last-warm-up') continue;
      const group = isTop(p) ? 'top' : 'work';
      const key = `${p.exerciseId}:${group}`;
      const row =
        rows.get(key) ??
        (() => {
          const r = {
            key,
            label: group === 'work' && p.tag === 'back-off' ? `${e.name} back-off` : e.name,
            group,
            cells: [] as LiftCell[],
            lift: LIFT_ORDER[e.lift],
            competition: e.role === 'competition',
          } satisfies LiftRow & { lift: number; competition: boolean };
          rows.set(key, r);
          return r;
        })();
      // One cell per week: the first day that has this lift.
      if (row.cells.some((c) => c.week === d.week)) continue;
      const sets = logged
        ? logged.data.entries
            // A swap whose plan line was since changed to that exercise follows the plan.
            .filter(
              (x) =>
                x.prescriptionId === p.id || (x.replaces === p.id && x.exerciseId === p.exerciseId),
            )
            .flatMap((x) => x.sets)
        : [];
      const made = sets.filter((s) => s.made && s.load);
      let cell: Omit<LiftCell, 'change'>;
      if (made.length > 0) {
        const heaviest = Math.max(...made.map((s) => inUnit(s.load ?? { value: 0, unit }, unit)));
        if (group === 'top') {
          const timed = made.find((s) => inUnit(s.load ?? { value: 0, unit }, unit) === heaviest);
          const detail =
            made.length > 1
              ? 'ladder'
              : timed?.rpe !== undefined
                ? `RPE ${String(timed.rpe)}`
                : timed?.repTime !== undefined
                  ? `${String(timed.repTime)} s`
                  : '';
          cell = { week: d.week, load: heaviest, detail, planned: false };
        } else {
          const work = made.filter((s) => inUnit(s.load ?? { value: 0, unit }, unit) === heaviest);
          cell = { week: d.week, load: heaviest, detail: doneText(work), planned: false };
        }
      } else {
        // Converted, unlike the text views: these cells compare loads week to week.
        const top = plannedTopWeight(p.load);
        const load = top ? inUnit(top, unit) : null;
        cell = {
          week: d.week,
          load,
          detail:
            group === 'top'
              ? ''
              : p.load.kind === 'ofSingle'
                ? `${setsReps(p)}, ${String(p.load.percent)}%`
                : setsReps(p),
          planned: true,
        };
      }
      const before = row.cells[row.cells.length - 1];
      // A ladder's top isn't comparable with a single planned top set.
      const comparable = before && before.detail !== 'ladder' && cell.detail !== 'ladder';
      const diff =
        comparable && before.load !== null && cell.load !== null ? cell.load - before.load : 0;
      row.cells.push({
        ...cell,
        change: diff === 0 ? null : `${diff > 0 ? '+' : '−'}${String(Math.abs(diff))}`,
      });
    }
  }
  return [...rows.values()]
    .sort(
      (a, b) =>
        (a.group === 'top' ? 0 : 1) - (b.group === 'top' ? 0 : 1) ||
        Number(b.competition) - Number(a.competition) ||
        a.lift - b.lift,
    )
    .map(({ key, label, group, cells }) => ({ key, label, group, cells }));
}

/** "3 × 10 @ 60", "3 × 8–12 · RPE 8", "2 × max" or "9, 8 @ 60": an accessory's plan. */
function accessoryPlan(p: Prescription, unit: Unit): string {
  const load =
    p.load.kind === 'weight'
      ? ` @ ${enteredText(p.load.weight, unit)}`
      : p.load.kind === 'percent'
        ? ` @ ${String(p.load.percent)}%`
        : p.load.kind === 'perSet'
          ? ` @ ${perSetLoadText(p.load, unit)}`
          : p.load.kind === 'step'
            ? ` @ ${stepText(p.load.steps)}`
            : p.load.kind === 'ofSingle'
              ? ` @ ${ofSingleText(p.load)}`
              : '';
  const rpe = p.rpe ? ` · RPE ${rpeText(p.rpe)}` : '';
  return `${setsReps(p)}${load}${rpe}`;
}

export interface AccessoryCell {
  week: number;
  /** Each logged set group ("50 × 10", "55 × 10 × 2"), or the plan as one line. */
  lines: string[];
  planned: boolean;
  /** The day was logged without this exercise. */
  missed: boolean;
  /** Another exercise done instead (a swap), or null. */
  swappedFor: string | null;
  /** Logged without a plan line (added in Log). */
  added?: true;
}

export interface AccessoryRow {
  key: string;
  day: number;
  label: string;
  cells: AccessoryCell[];
}

/**
 * Each day's accessories (exercises that aren't squat, bench, deadlift or a variation) across the
 * weeks, like a training sheet: every working set that was logged, else the plan. Exercises
 * added in Log (no plan line) show too. One row per day number and exercise, in the order they
 * first appear.
 */
export function accessoryRows(
  blockId: string,
  block: Block,
  sessions: readonly Rec<Session>[],
  exercises: ReadonlyMap<string, Exercise>,
  unit: Unit,
): AccessoryRow[] {
  const rows = new Map<string, AccessoryRow>();
  const rowFor = (day: number, exerciseId: string) => {
    const key = `${String(day)}:${exerciseId}`;
    let row = rows.get(key);
    if (!row) {
      row = { key, day, label: exercises.get(exerciseId)?.name ?? 'Unknown exercise', cells: [] };
      rows.set(key, row);
    }
    return row;
  };
  const working = (x: Session['entries'][number]) => x.sets.filter((s) => s.tag !== 'warm-up');
  const days = [...block.days].sort((a, b) => a.week - b.week || a.day - b.day);
  for (const d of days) {
    const logged = sessionFor(sessions, blockId, d);
    for (const p of d.items) {
      if (exercises.get(p.exerciseId)?.lift) continue;
      const row = rowFor(d.day, p.exerciseId);
      // One cell per week: the first time the exercise is on that day.
      if (row.cells.some((c) => c.week === d.week)) continue;
      const entries = logged?.data.entries ?? [];
      // A swap whose plan line was since changed to that exercise follows the plan.
      const own = entries
        .filter(
          (x) =>
            x.prescriptionId === p.id || (x.replaces === p.id && x.exerciseId === p.exerciseId),
        )
        .flatMap(working);
      const swap = entries.find(
        (x) => x.replaces === p.id && x.exerciseId !== p.exerciseId && working(x).length > 0,
      );
      const base = { week: d.week, planned: false, missed: false, swappedFor: null };
      if (own.length > 0) row.cells.push({ ...base, lines: setGroups(own, unit) });
      else if (swap) {
        row.cells.push({
          ...base,
          lines: setGroups(working(swap), unit),
          swappedFor: exercises.get(swap.exerciseId)?.name ?? 'Unknown exercise',
        });
      } else {
        row.cells.push({
          ...base,
          lines: [accessoryPlan(p, unit)],
          planned: true,
          missed: !!logged,
        });
      }
    }
    // Exercises added in Log: not on any of this day's plan lines (nor a swap for one).
    const onPlan = new Set(d.items.map((p) => p.id));
    for (const x of logged?.data.entries ?? []) {
      const linked = [x.prescriptionId, x.replaces].some(
        (id) => id !== undefined && onPlan.has(id),
      );
      const sets = working(x);
      if (linked || sets.length === 0 || exercises.get(x.exerciseId)?.lift) continue;
      const row = rowFor(d.day, x.exerciseId);
      const cell = {
        week: d.week,
        lines: setGroups(sets, unit),
        planned: false,
        missed: false,
        swappedFor: null,
        added: true as const,
      };
      const i = row.cells.findIndex((c) => c.week === d.week);
      // Logged without its plan line: the sets replace "not logged".
      if (i === -1) row.cells.push(cell);
      else if (row.cells[i]?.planned) row.cells[i] = cell;
    }
  }
  return [...rows.values()].sort((a, b) => a.day - b.day);
}

export interface EditGridCell {
  week: number;
  /** The exercise planned in this row that week, or null (a shorter day, or no such day). */
  item: Prescription | null;
  /** The cell's exercise name when it isn't the row's. */
  other: string | null;
  /** "6 × 2 @ 272.5", or empty without an item. */
  text: string;
  /** The heaviest planned weight against the week before, same exercise: "+5", "−20", or null. */
  change: string | null;
}

export interface EditGridDay {
  day: number;
  /** Each week's planned day with this number, or null when that week has none. */
  weeks: { week: number; planned: PlannedDay | null }[];
  /** Rows by position in the day: the first exercise of each week, then the second, and so on. */
  rows: { label: string; cells: EditGridCell[] }[];
}

/**
 * The block as an editing grid (coach, 2026-12-05): one table per day number, a row per position
 * in the day, a column per week, so a progression can be planned across weeks side by side.
 */
export function editGrid(
  block: Block,
  names: ReadonlyMap<string, string>,
  unit: Unit,
): EditGridDay[] {
  const weeks = Array.from({ length: block.weeks }, (_, i) => i + 1);
  const dayNumbers = [...new Set(block.days.map((d) => d.day))].sort((a, b) => a - b);
  const nameOf = (id: string) => names.get(id) ?? 'Unknown exercise';
  return dayNumbers.map((day) => {
    const planned = weeks.map((week) => ({
      week,
      planned: block.days.find((d) => d.week === week && d.day === day) ?? null,
    }));
    const length = Math.max(0, ...planned.map((w) => w.planned?.items.length ?? 0));
    const rows = Array.from({ length }, (_, i) => {
      const items = planned.map((w) => w.planned?.items[i] ?? null);
      const first = items.find((x) => x !== null);
      const cells = items.map((item, k): EditGridCell => {
        const before = k > 0 ? (items[k - 1] ?? null) : null;
        const top = item ? plannedTopWeight(item.load) : null;
        const prev =
          item && before?.exerciseId === item.exerciseId ? plannedTopWeight(before.load) : null;
        const diff = top && prev ? round(inUnit(top, unit) - inUnit(prev, unit)) : 0;
        return {
          week: planned[k]?.week ?? k + 1,
          item,
          other:
            item && first && item.exerciseId !== first.exerciseId ? nameOf(item.exerciseId) : null,
          text: item ? compact(item, unit) : '',
          change: diff === 0 ? null : `${diff > 0 ? '+' : '−'}${String(Math.abs(diff))}`,
        };
      });
      return { label: first ? nameOf(first.exerciseId) : '', cells };
    });
    return { day, weeks: planned, rows };
  });
}
