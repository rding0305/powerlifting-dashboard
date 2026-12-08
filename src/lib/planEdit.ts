/**
 * Editing a block's plan: pure functions that return a new block. Prescription ids are fresh
 * wherever a prescription is copied, so a logged set never points at two plan rows.
 */
import type { Unit } from './commonSchemas.js';
import { addDays } from './days.js';
import type { Block, PlannedDay, Prescription, Skip } from './schemas.js';
import { fromKg, toKg } from './units.js';

export type IdMaker = () => string;

export interface Progression {
  /** Added to every planned weight (in its own unit after conversion); null for none. */
  load: { value: number; unit: Unit } | null;
  /** Added to fixed reps, both ends of a range and every set's own reps; AMRAP is left alone. */
  reps: number;
}

const quarter = (n: number) => Math.round(n * 4) / 4;

/** One prescription moved on by a progression, with a fresh id. */
export function progress(p: Prescription, step: Progression, newId: IdMaker): Prescription {
  const stepLoad = step.load;
  const load =
    p.load.kind === 'weight' && step.load
      ? {
          kind: 'weight' as const,
          weight: {
            value: quarter(p.load.weight.value + fromKg(toKg(step.load), p.load.weight.unit)),
            unit: p.load.weight.unit,
          },
        }
      : p.load.kind === 'perSet' && stepLoad
        ? (() => {
            const by = fromKg(toKg(stepLoad), p.load.unit);
            return { ...p.load, each: p.load.each.map((v) => quarter(v + by)) };
          })()
        : p.load;
  const reps =
    p.reps.kind === 'fixed'
      ? { kind: 'fixed' as const, n: Math.max(1, p.reps.n + step.reps) }
      : p.reps.kind === 'range'
        ? {
            kind: 'range' as const,
            min: Math.max(1, p.reps.min + step.reps),
            max: Math.max(2, p.reps.max + step.reps),
          }
        : p.reps.kind === 'perSet'
          ? { kind: 'perSet' as const, each: p.reps.each.map((r) => Math.max(1, r + step.reps)) }
          : p.reps;
  return { ...p, id: newId(), load, reps };
}

/**
 * Copy week `from` onto week `to` with a progression (replacing any days already in `to`).
 * Dates move by 7 days per week of distance. Grows the block if `to` is past its end. With
 * `only`, the step goes to those lines; the rest are copied as they are (coach, 2026-12-08).
 */
export function copyWeek(
  block: Block,
  from: number,
  to: number,
  step: Progression,
  newId: IdMaker,
  only?: (p: Prescription) => boolean,
): Block {
  const source = block.days.filter((d) => d.week === from);
  // A copy is a fresh day: a skip stays with the day it was made on.
  const copied: PlannedDay[] = source.map((d) => ({
    week: to,
    day: d.day,
    ...(d.date ? { date: addDays(d.date, (to - from) * 7) } : {}),
    items: d.items.map((p) =>
      !only || only(p) ? progress(p, step, newId) : { ...p, id: newId() },
    ),
  }));
  const days = [...block.days.filter((d) => d.week !== to), ...copied].sort(
    (a, b) => a.week - b.week || a.day - b.day,
  );
  return { ...block, weeks: Math.max(block.weeks, to), days };
}

/** The day after the block's last planned date (or its start plus its length in weeks). */
export function blockEnd(block: Block): string {
  const dates = block.days.flatMap((d) => (d.date ? [d.date] : [])).sort();
  const last = dates[dates.length - 1];
  return last ? addDays(last, 1) : addDays(block.startDate, block.weeks * 7);
}

/**
 * A draft of the next block: same days and exercises, dates moved to start at `start`
 * (keeping each day's weekday offset), a fresh id for every prescription.
 */
export function nextBlockFrom(block: Block, name: string, start: string, newId: IdMaker): Block {
  const shift = (date: string) => {
    const offset = Math.round(
      (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${block.startDate}T00:00:00Z`)) / 86_400_000,
    );
    return addDays(start, offset);
  };
  return {
    athleteId: block.athleteId,
    name,
    type: block.type,
    startDate: start,
    weeks: block.weeks,
    daysPerWeek: block.daysPerWeek,
    status: 'draft',
    ...(block.goal ? { goal: block.goal } : {}),
    days: block.days.map((d) => ({
      week: d.week,
      day: d.day,
      ...(d.date ? { date: shift(d.date) } : {}),
      items: d.items.map((p) => ({ ...p, id: newId() })),
    })),
  };
}

/**
 * An empty day in a week: day `dayNumber`, or after the week's last day. Its date follows the same
 * day a week before or after (so a Mon/Wed/Fri/Sun pattern carries on), else the day after the
 * week's last dated day, else the week's first day.
 */
export function addDay(block: Block, week: number, dayNumber?: number): Block {
  const inWeek = block.days.filter((d) => d.week === week);
  const n = dayNumber ?? Math.max(0, ...inWeek.map((d) => d.day)) + 1;
  if (inWeek.some((d) => d.day === n)) return block;
  const dateOf = (w: number) => block.days.find((d) => d.week === w && d.day === n)?.date;
  const before = dateOf(week - 1);
  const after = dateOf(week + 1);
  const lastDate = inWeek
    .flatMap((d) => (d.date ? [d.date] : []))
    .sort()
    .pop();
  const date = before
    ? addDays(before, 7)
    : after
      ? addDays(after, -7)
      : lastDate
        ? addDays(lastDate, 1)
        : addDays(block.startDate, (week - 1) * 7);
  const day: PlannedDay = { week, day: n, date, items: [] };
  return {
    ...block,
    daysPerWeek: Math.max(block.daysPerWeek, n),
    days: [...block.days, day].sort((a, b) => a.week - b.week || a.day - b.day),
  };
}

/** Replace one day (found by week and day number). */
export function setDay(block: Block, day: PlannedDay): Block {
  return {
    ...block,
    days: block.days.map((d) => (d.week === day.week && d.day === day.day ? day : d)),
  };
}

/** Mark one day skipped with a reason, or (`null`) take the skip off. */
export function skipDay(block: Block, week: number, day: number, skip: Skip | null): Block {
  return {
    ...block,
    days: block.days.map((d) => {
      if (d.week !== week || d.day !== day) return d;
      const { week: w, day: n, date, items } = d;
      return {
        week: w,
        day: n,
        ...(date ? { date } : {}),
        items,
        ...(skip ? { skipped: skip } : {}),
      };
    }),
  };
}

/** Give one day a new date. A skip comes off it: the day is moved to be done then. */
export function moveDay(block: Block, week: number, day: number, date: string): Block {
  return {
    ...block,
    days: block.days.map((d) => {
      if (d.week !== week || d.day !== day) return d;
      const { week: w, day: n, items } = d;
      return { week: w, day: n, date, items };
    }),
  };
}

/**
 * Remove a week and its days. Later weeks move up one and their dates a week earlier, so the
 * block stays continuous. Sessions point at week numbers, so the caller refuses when that week or
 * a later one has a logged session. A block's only week stays.
 */
export function removeWeek(block: Block, week: number): Block {
  if (block.weeks <= 1) return block;
  const days = block.days.flatMap((d) => {
    if (d.week < week) return [d];
    if (d.week === week) return [];
    return [{ ...d, week: d.week - 1, ...(d.date ? { date: addDays(d.date, -7) } : {}) }];
  });
  return { ...block, weeks: block.weeks - 1, days };
}

/**
 * Do a week again: a copy of it (same loads and reps, fresh ids, no skips) goes right after it,
 * dated a week later, and later weeks move back one and a week later. The inverse of removeWeek,
 * and like it the caller refuses when a later week has a logged session. At most 20 weeks.
 */
export function repeatWeek(block: Block, week: number, newId: IdMaker): Block {
  if (block.weeks >= 20) return block;
  const later = (d: PlannedDay): PlannedDay => ({
    ...d,
    week: d.week + 1,
    ...(d.date ? { date: addDays(d.date, 7) } : {}),
  });
  const copies = block.days
    .filter((d) => d.week === week)
    .map(({ week: w, day, date, items }) =>
      later({
        week: w,
        day,
        ...(date ? { date } : {}),
        items: items.map((p) => ({ ...p, id: newId() })),
      }),
    );
  const days = [
    ...block.days.filter((d) => d.week <= week),
    ...copies,
    ...block.days.filter((d) => d.week > week).map(later),
  ].sort((a, b) => a.week - b.week || a.day - b.day);
  return { ...block, weeks: block.weeks + 1, days };
}

/**
 * Reorder a week's days: day `day` trades its exercises with the day before (-1) or after (1)
 * it in the week. Dates, day numbers and skips stay put (sessions and Today follow them), so the
 * workouts change places. The caller refuses when either day has a logged session.
 */
export function moveDayWork(block: Block, week: number, day: number, by: -1 | 1): Block {
  const inWeek = block.days.filter((d) => d.week === week).sort((a, b) => a.day - b.day);
  const at = inWeek.findIndex((d) => d.day === day);
  const here = inWeek[at];
  const there = inWeek[at + by];
  if (!here || !there) return block;
  return {
    ...block,
    days: block.days.map((d) =>
      d === here ? { ...d, items: there.items } : d === there ? { ...d, items: here.items } : d,
    ),
  };
}

/** Remove a day; later days in the week keep their numbers (sessions point at them). */
export function removeDay(block: Block, week: number, day: number): Block {
  return { ...block, days: block.days.filter((d) => !(d.week === week && d.day === day)) };
}

/** Which planned days a swap changes: just that one, or that day number in later weeks too. */
export type SwapScope = 'day' | 'later';

/**
 * The days a swap of one planned exercise would change: the swapped line itself, and with
 * `later`, every line of the same exercise on the same day number in later weeks, except on days
 * already logged (their sets followed the old exercise).
 */
export function swapTargets(
  block: Block,
  week: number,
  day: number,
  prescriptionId: string,
  scope: SwapScope,
  isLogged: (week: number, day: number) => boolean,
): { week: number; day: number; prescriptionId: string }[] {
  const from = block.days
    .find((d) => d.week === week && d.day === day)
    ?.items.find((p) => p.id === prescriptionId);
  if (!from) return [];
  const later =
    scope === 'later'
      ? block.days
          .filter((d) => d.day === day && d.week > week && !isLogged(d.week, d.day))
          .flatMap((d) =>
            d.items
              .filter((p) => p.exerciseId === from.exerciseId)
              .map((p) => ({ week: d.week, day: d.day, prescriptionId: p.id })),
          )
      : [];
  return [{ week, day, prescriptionId }, ...later];
}

/** Point the given plan lines at another exercise; their sets, reps and load stay. */
export function swapExercise(
  block: Block,
  targets: readonly { week: number; day: number; prescriptionId: string }[],
  exerciseId: string,
): Block {
  const hit = (d: PlannedDay, p: Prescription) =>
    targets.some((t) => t.week === d.week && t.day === d.day && t.prescriptionId === p.id);
  return {
    ...block,
    days: block.days.map((d) =>
      d.items.some((p) => hit(d, p))
        ? { ...d, items: d.items.map((p) => (hit(d, p) ? { ...p, exerciseId } : p)) }
        : d,
    ),
  };
}
