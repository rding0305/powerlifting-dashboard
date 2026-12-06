/**
 * A report's suggested changes against a block (spec part 5): apply one, undo it, and say what it
 * does. Pure; the server loads the block, refuses days that already have a logged session, and
 * saves the result. Apply records the touched day (or the settings) before and after, so Undo can
 * restore it, and only while nothing else has changed it since.
 */
import type { Unit } from './commonSchemas.js';
import { addDays } from './days.js';
import { nameKey } from './exerciseNames.js';
import type { ChangeView, ReportChange, Snapshot } from './reports.js';
import {
  blockSchema,
  type Block,
  type Exercise,
  type PlannedDay,
  type Prescription,
} from './schemas.js';
import { prescriptionText } from './today.js';

export interface ChangeContext {
  /** Exercise id → exercise. */
  exercises: ReadonlyMap<string, Exercise>;
  newId: () => string;
  unit: Unit;
}

export type ApplyResult =
  { ok: true; block: Block; before: Snapshot; after: Snapshot } | { ok: false; error: string };

/** The exercise id a name (or alias) means, or null. */
export function exerciseIdFor(name: string, exercises: ReadonlyMap<string, Exercise>) {
  const key = nameKey(name);
  for (const [id, e] of exercises) {
    if ([e.name, ...e.aliases].some((n) => nameKey(n) === key)) return id;
  }
  return null;
}

function findPrescription(
  block: Block,
  id: string,
): { day: PlannedDay; item: Prescription } | null {
  for (const day of block.days) {
    const item = day.items.find((p) => p.id === id);
    if (item) return { day, item };
  }
  return null;
}

/** The planned day a change touches (week and day), or 'settings', or null if it's gone. */
export function changeTarget(
  block: Block,
  change: ReportChange,
): { week: number; day: number } | 'settings' | null {
  if (change.op === 'settings') return 'settings';
  if (change.op === 'add') return { week: change.week, day: change.day };
  const found = findPrescription(block, change.prescriptionId);
  return found ? { week: found.day.week, day: found.day.day } : null;
}

type Settings = Extract<Snapshot, { kind: 'settings' }>['value'];

const settingsOf = (b: Block): Settings => ({
  name: b.name,
  type: b.type,
  weeks: b.weeks,
  daysPerWeek: b.daysPerWeek,
  ...(b.goal === undefined ? {} : { goal: b.goal }),
});

const dayOf = (block: Block, week: number, day: number) =>
  block.days.find((d) => d.week === week && d.day === day) ?? null;

/** Put a day in (or take it out, for null), keeping days in week and day order. */
function withDay(block: Block, week: number, day: number, value: PlannedDay | null): Block {
  const rest = block.days.filter((d) => !(d.week === week && d.day === day));
  return {
    ...block,
    days: (value ? [...rest, value] : rest).sort((a, b) => a.week - b.week || a.day - b.day),
  };
}

function without<T extends object>(o: T, key: keyof T): T {
  return Object.fromEntries(Object.entries(o).filter(([k]) => k !== key)) as T;
}

/** The prescription an edit makes. */
function edited(p: Prescription, c: Extract<ReportChange, { op: 'edit' }>): Prescription {
  // Reps per set carry their own set count, so a reps change without sets keeps the two in step.
  const sets =
    c.sets ??
    (c.reps?.kind === 'perSet'
      ? c.reps.each.length
      : c.load?.kind === 'perSet'
        ? c.load.each.length
        : undefined);
  let next: Prescription = {
    ...p,
    ...(sets === undefined ? {} : { sets }),
    ...(c.reps === undefined ? {} : { reps: c.reps }),
    ...(c.load === undefined ? {} : { load: c.load }),
  };
  if (c.rpe === null) next = without(next, 'rpe');
  else if (c.rpe !== undefined) next = { ...next, rpe: c.rpe };
  if (c.note === null) next = without(next, 'note');
  else if (c.note !== undefined) next = { ...next, note: c.note };
  return next;
}

/** The block if it still passes the block schema (days inside it, no two on one slot). */
function validated(block: Block): Block | null {
  const parsed = blockSchema.safeParse(block);
  return parsed.success ? parsed.data : null;
}

/** Apply one change to a block. */
export function applyChange(block: Block, change: ReportChange, ctx: ChangeContext): ApplyResult {
  if (change.op === 'settings') {
    let next: Block = {
      ...block,
      ...(change.name === undefined ? {} : { name: change.name }),
      ...(change.type === undefined ? {} : { type: change.type }),
      ...(change.weeks === undefined ? {} : { weeks: change.weeks }),
      ...(change.daysPerWeek === undefined ? {} : { daysPerWeek: change.daysPerWeek }),
    };
    if (change.goal === null || change.goal === '') next = without(next, 'goal');
    else if (change.goal !== undefined) next = { ...next, goal: change.goal };
    const ok = validated(next);
    if (!ok)
      return { ok: false, error: 'Those settings would leave planned days outside the block.' };
    return {
      ok: true,
      block: ok,
      before: { kind: 'settings', value: settingsOf(block) },
      after: { kind: 'settings', value: settingsOf(ok) },
    };
  }

  let week: number;
  let dayNumber: number;
  let nextDay: PlannedDay | null;
  if (change.op === 'add') {
    week = change.week;
    dayNumber = change.day;
    if (week > block.weeks || dayNumber > block.daysPerWeek) {
      return { ok: false, error: 'That day is outside the block.' };
    }
    const exerciseId = exerciseIdFor(change.exercise, ctx.exercises);
    if (!exerciseId)
      return { ok: false, error: `“${change.exercise}” isn’t in the exercise library.` };
    const day: PlannedDay = dayOf(block, week, dayNumber) ?? {
      week,
      day: dayNumber,
      date: addDays(block.startDate, (week - 1) * 7 + dayNumber - 1),
      items: [],
    };
    const item: Prescription = {
      id: ctx.newId(),
      exerciseId,
      sets: change.sets,
      reps: change.reps,
      load: change.load,
      tag: change.tag,
      ...(change.rpe ? { rpe: change.rpe } : {}),
      ...(change.note ? { note: change.note } : {}),
    };
    const at = change.after
      ? day.items.findIndex((p) => p.id === change.after)
      : day.items.length - 1;
    if (at < 0 && change.after)
      return { ok: false, error: 'The prescription to add after is gone.' };
    nextDay = { ...day, items: [...day.items.slice(0, at + 1), item, ...day.items.slice(at + 1)] };
  } else {
    const found = findPrescription(block, change.prescriptionId);
    if (!found) return { ok: false, error: 'That prescription is no longer in the plan.' };
    week = found.day.week;
    dayNumber = found.day.day;
    const replace = (p: Prescription | null) => ({
      ...found.day,
      items: found.day.items.flatMap((x) => (x.id === found.item.id ? (p ? [p] : []) : [x])),
    });
    if (change.op === 'remove') nextDay = replace(null);
    else if (change.op === 'edit') nextDay = replace(edited(found.item, change));
    else {
      const exerciseId = exerciseIdFor(change.exercise, ctx.exercises);
      if (!exerciseId) {
        return { ok: false, error: `“${change.exercise}” isn’t in the exercise library.` };
      }
      nextDay = replace({ ...found.item, exerciseId });
    }
  }

  const before = dayOf(block, week, dayNumber);
  const ok = validated(withDay(block, week, dayNumber, nextDay));
  if (!ok) return { ok: false, error: 'That change would make the planned day invalid.' };
  return {
    ok: true,
    block: ok,
    before: { kind: 'day', week, day: dayNumber, value: before },
    after: { kind: 'day', week, day: dayNumber, value: dayOf(ok, week, dayNumber) },
  };
}

/** JSON with sorted keys, so equal records compare equal whatever their key order. */
export function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );
}

function snapshotNow(block: Block, s: Snapshot): Snapshot {
  return s.kind === 'settings'
    ? { kind: 'settings', value: settingsOf(block) }
    : { kind: 'day', week: s.week, day: s.day, value: dayOf(block, s.week, s.day) };
}

/** Undo an applied change: only while the day (or settings) is still as Apply left it. */
export function undoChange(
  block: Block,
  applied: { before: Snapshot; after: Snapshot },
): { ok: true; block: Block } | { ok: false; error: string } {
  if (canonical(snapshotNow(block, applied.after)) !== canonical(applied.after)) {
    return {
      ok: false,
      error: 'That day has changed since this was applied. Edit it in Plan instead.',
    };
  }
  const b = applied.before;
  let next: Block;
  if (b.kind === 'settings') {
    next = without({ ...block, ...b.value }, 'goal');
    if (b.value.goal !== undefined) next = { ...next, goal: b.value.goal };
  } else {
    next = withDay(block, b.week, b.day, b.value);
  }
  const ok = validated(next);
  return ok
    ? { ok: true, block: ok }
    : { ok: false, error: 'Undoing would leave planned days outside the block.' };
}

// ---------------------------------------------------------------- how Review shows a change

function dayLabel(block: Block, week: number, day: number): string {
  const date = dayOf(block, week, day)?.date;
  return `${block.name}, week ${String(week)} day ${String(day)}${date ? ` (${date})` : ''}`;
}

const settingsText = (s: Settings) =>
  `${s.name}, ${s.type}, ${String(s.weeks)} weeks × ${String(s.daysPerWeek)} days${
    s.goal ? `, goal: ${s.goal}` : ''
  }`;

/** Where a change goes and what it was and will be, or null when it no longer fits the block. */
export function describeChange(
  block: Block,
  change: ReportChange,
  ctx: ChangeContext,
): ChangeView | null {
  const result = applyChange(block, change, ctx);
  if (!result.ok) return null;
  const { before, after } = result;
  if (before.kind === 'settings' && after.kind === 'settings') {
    return {
      where: `${block.name} settings`,
      before: settingsText(before.value),
      after: settingsText(after.value),
    };
  }
  if (before.kind !== 'day' || after.kind !== 'day') return null;
  const text = (p: Prescription | undefined) =>
    p
      ? `${ctx.exercises.get(p.exerciseId)?.name ?? 'Exercise'} ${prescriptionText(p)}${
          p.tag === 'working' ? '' : ` (${p.tag})`
        }${p.note ? `: ${p.note}` : ''}`
      : '';
  const oldIds = new Set(before.value?.items.map((p) => p.id));
  const target = 'prescriptionId' in change ? change.prescriptionId : null;
  const was = before.value?.items.find((p) => p.id === target);
  const now =
    change.op === 'add'
      ? after.value?.items.find((p) => !oldIds.has(p.id))
      : after.value?.items.find((p) => p.id === target);
  return {
    where: dayLabel(result.block, before.week, before.day),
    before: change.op === 'add' ? 'Not planned' : text(was),
    after: change.op === 'remove' ? 'Removed' : text(now),
  };
}
