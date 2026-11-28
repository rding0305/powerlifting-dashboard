/**
 * Read-first views of a block: the days grid (weeks across, days down, each day's main work and
 * whether it was logged) and the lift rows (each main lift and variation across the weeks, what
 * was done where it was logged, else what is planned).
 */
import type { Unit } from './commonSchemas.js';
import type { Block, Exercise, LoggedSet, PlannedDay, Prescription, Session } from './schemas.js';
import { setsRepsText, type Rec } from './today.js';
import { fromKg, toKg } from './units.js';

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

/** "1 @ 305", "6 × 2 @ 270", "4 singles, work up", "2 × 8" or "9, 8 @ 60". */
function compact(p: Prescription, unit: Unit): string {
  const load = p.load.kind === 'weight' ? ` @ ${String(inUnit(p.load.weight, unit))}` : '';
  if (p.reps.kind === 'fixed' && p.reps.n === 1 && p.load.kind !== 'weight' && p.sets > 1) {
    return `${String(p.sets)} singles, work up`;
  }
  return p.sets === 1 && p.reps.kind === 'fixed' && p.reps.n === 1
    ? `1${load}`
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
  p.tag === 'top' || (p.reps.kind === 'fixed' && p.reps.n === 1 && p.load.kind !== 'weight');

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
      if (!e?.lift) continue;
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
        const load = p.load.kind === 'weight' ? inUnit(p.load.weight, unit) : null;
        cell = {
          week: d.week,
          load,
          detail: group === 'top' ? '' : setsReps(p),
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
