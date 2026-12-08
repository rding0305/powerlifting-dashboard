/**
 * Fill one exercise line across weeks (coach, 2026-12-08): sets × reps by phase, a start load and
 * a weekly step, each week stepped, held or left as is. "The same line" in another week is the
 * same exercise at the same place among that exercise's lines on the same day number, so a bench
 * single and the bench back-offs after it stay apart. Logged weeks and weeks without that day are
 * left alone (the load still steps past them); a week with the day but not the line gets it.
 */
import type { IdMaker } from './planEdit.js';
import type { Block, PlannedDay, PlannedLoad, Prescription } from './schemas.js';

export type FillAction = 'step' | 'hold' | 'leave';

export interface FillPlan {
  /** The line the fill starts from. */
  week: number;
  day: number;
  prescriptionId: string;
  /** The last week filled. */
  through: number;
  /** Sets × reps from each phase's first week; the first phase starts at `week`. */
  phases: readonly { from: number; sets: number; reps: number }[];
  /** In the line's own unit; null when the line's load isn't one weight (it stays as planned). */
  load: { start: number; step: number } | null;
  /** Weeks after the first; a week not listed adds the step. */
  actions: Readonly<Record<number, FillAction>>;
}

export interface FillWeek {
  week: number;
  date: string | null;
  /** start: the first week; fill: changed; leave: chosen to stay; logged / noDay: can't change. */
  status: 'start' | 'fill' | 'leave' | 'logged' | 'noDay';
  action: FillAction;
  sets: number | null;
  reps: number | null;
  load: number | null;
}

const quarter = (v: number) => Math.round(v * 4) / 4;

const repsOf = (p: Prescription) =>
  p.reps.kind === 'fixed'
    ? p.reps.n
    : p.reps.kind === 'range'
      ? p.reps.min
      : p.reps.kind === 'perSet'
        ? (p.reps.each[0] ?? 0)
        : 0;
const weightOf = (p: Prescription) => (p.load.kind === 'weight' ? p.load.weight.value : 0);
/** How unlike two lines of one exercise are (a single against back-offs is far apart). */
const distance = (a: Prescription, b: Prescription) =>
  Math.abs(a.sets - b.sets) +
  Math.abs(repsOf(a) - repsOf(b)) +
  (a.tag === b.tag ? 0 : 1) +
  Math.abs(weightOf(a) - weightOf(b)) / 20;

/**
 * Pair the exercise's lines in the source day with its lines in another day, in order, closest
 * first; returns the line paired with `line`, or null when that day has no line for it.
 */
function matchLine(
  source: PlannedDay,
  line: Prescription,
  target: PlannedDay,
): Prescription | null {
  const from = source.items.filter((p) => p.exerciseId === line.exerciseId);
  const to = target.items.filter((p) => p.exerciseId === line.exerciseId);
  const at = from.indexOf(line);
  if (from.length === to.length) return to[at] ?? null;
  // Order-preserving pairing of as many lines as both days have, at the least total distance.
  const best = (i: number, j: number): { cost: number; pairs: [number, number][] } => {
    const left = Math.min(from.length - i, to.length - j);
    if (left === 0) return { cost: 0, pairs: [] };
    const options: { cost: number; pairs: [number, number][] }[] = [];
    const a = from[i];
    const b = to[j];
    if (a && b) {
      const rest = best(i + 1, j + 1);
      options.push({ cost: distance(a, b) + rest.cost, pairs: [[i, j], ...rest.pairs] });
    }
    if (from.length - i > to.length - j) options.push(best(i + 1, j));
    if (to.length - j > from.length - i) options.push(best(i, j + 1));
    return options.reduce((x, y) => (y.cost < x.cost ? y : x));
  };
  const pair = best(0, 0).pairs.find(([i]) => i === at);
  return pair ? (to[pair[1]] ?? null) : null;
}

function findDay(block: Block, week: number, day: number): PlannedDay | undefined {
  return block.days.find((d) => d.week === week && d.day === day);
}

function source(block: Block, plan: FillPlan) {
  const day = findDay(block, plan.week, plan.day);
  const line = day?.items.find((p) => p.id === plan.prescriptionId);
  return day && line ? { day, line } : null;
}

function phaseAt(plan: FillPlan, week: number) {
  return (
    [...plan.phases]
      .sort((a, b) => a.from - b.from)
      .filter((p) => p.from <= week)
      .pop() ?? plan.phases[0]
  );
}

/** What the fill would do to each week, from the first through `through`. */
export function fillPreview(
  block: Block,
  plan: FillPlan,
  isLogged: (week: number, day: number) => boolean,
): FillWeek[] {
  const rows: FillWeek[] = [];
  let load = plan.load?.start ?? null;
  for (let week = plan.week; week <= Math.min(plan.through, block.weeks); week++) {
    const day = findDay(block, week, plan.day);
    const first = week === plan.week;
    const action: FillAction = first ? 'step' : (plan.actions[week] ?? 'step');
    const status: FillWeek['status'] = !day
      ? 'noDay'
      : isLogged(week, plan.day)
        ? 'logged'
        : first
          ? 'start'
          : action === 'leave'
            ? 'leave'
            : 'fill';
    const filled = status === 'start' || status === 'fill';
    // Every week after the first adds the step, logged ones and ones without the day included
    // (the weeks still pass); only a week held or left doesn't.
    const steps = !first && (status === 'fill' ? action === 'step' : status !== 'leave');
    if (steps && load !== null && plan.load) {
      load = quarter(load + plan.load.step);
    }
    const phase = phaseAt(plan, week);
    rows.push({
      week,
      date: day?.date ?? null,
      status,
      action,
      sets: filled && phase ? phase.sets : null,
      reps: filled && phase ? phase.reps : null,
      load: filled ? load : null,
    });
  }
  return rows;
}

/** A load resized to `sets` when it has one weight per set (repeating the last). */
function fitLoad(load: PlannedLoad, sets: number): PlannedLoad {
  if (load.kind !== 'perSet') return load;
  const last = load.each[load.each.length - 1] ?? 0;
  return {
    ...load,
    each: Array.from({ length: sets }, (_, i) => load.each[i] ?? last),
  };
}

/** The block with the fill applied (see fillPreview for what changes). */
export function fillLine(
  block: Block,
  plan: FillPlan,
  isLogged: (week: number, day: number) => boolean,
  newId: IdMaker,
): Block {
  const from = source(block, plan);
  if (!from) return block;
  const unit = from.line.load.kind === 'weight' ? from.line.load.weight.unit : null;
  const rows = new Map(
    fillPreview(block, plan, isLogged)
      .filter((r) => r.status === 'start' || r.status === 'fill')
      .map((r) => [r.week, r]),
  );
  const shape = (base: Prescription, r: FillWeek, id: string): Prescription => {
    const sets = r.sets ?? base.sets;
    return {
      ...base,
      id,
      sets,
      reps: { kind: 'fixed', n: r.reps ?? 1 },
      load:
        r.load !== null && unit
          ? { kind: 'weight', weight: { value: r.load, unit } }
          : fitLoad(base.load, sets),
    };
  };
  return {
    ...block,
    days: block.days.map((d) => {
      const r = d.day === plan.day ? rows.get(d.week) : undefined;
      if (!r) return d;
      const target = d === from.day ? from.line : matchLine(from.day, from.line, d);
      if (target) {
        return { ...d, items: d.items.map((p) => (p === target ? shape(p, r, p.id) : p)) };
      }
      // Missing here: right before the next line of the source day that this day has, else last.
      const later = from.day.items.slice(from.day.items.indexOf(from.line) + 1);
      const next = later
        .map((p) =>
          p.exerciseId === from.line.exerciseId
            ? matchLine(from.day, p, d)
            : d.items.find((x) => x.exerciseId === p.exerciseId),
        )
        .find((p) => p !== null && p !== undefined);
      const at = next ? d.items.indexOf(next) : d.items.length;
      const items = [...d.items];
      items.splice(at, 0, shape(from.line, r, newId()));
      return { ...d, items };
    }),
  };
}
