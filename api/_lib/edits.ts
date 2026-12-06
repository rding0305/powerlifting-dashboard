/**
 * Writes from the app. Every record is validated against its kind's schema before it is stored.
 * The server, never the browser, decides the times that points depend on: a session's
 * `createdAt` and each daily-log field's first-entered time. Editing keeps the original times,
 * so clearing and re-entering a value can't move it into the points window.
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  isoDateSchema,
  recordIdSchema,
  textSchema,
  weightSchema,
} from '../../src/lib/commonSchemas.js';
import { todayIn } from '../../src/lib/dates.js';
import { canonical } from '../../src/lib/reportChanges.js';
import { nameKey } from '../../src/lib/exerciseNames.js';
import {
  athleteSchema,
  blockSchema,
  DAY_FIELDS,
  dayLogSchema,
  exerciseSchema,
  sessionSchema,
  type DayLog,
} from '../../src/lib/schemas.js';
import { KIND_SCHEMAS } from './kinds.js';
import type { Kind, RecordStore } from './store.js';

export class EditError extends Error {
  constructor(
    readonly status: 404 | 409 | 422,
    message: string,
  ) {
    super(message);
    this.name = 'EditError';
  }
}

export const SAVABLE = [
  'athlete',
  'exercise',
  'block',
  'meet',
  'note',
  'idea',
  'target',
  'session',
] as const;
/** Athletes and exercises are archived or renamed, never deleted: sessions point at them. */
export const DELETABLE = ['block', 'meet', 'note', 'idea', 'target', 'session', 'day'] as const;

export const saveBodySchema = z.strictObject({
  kind: z.enum(SAVABLE),
  id: recordIdSchema.optional(),
  data: z.record(z.string(), z.unknown()),
  /**
   * The record as this phone loaded it. When it no longer matches what is stored, someone saved
   * a change since (another phone, or Apply on Review), and the save is refused rather than
   * silently overwriting it.
   */
  expected: z.record(z.string(), z.unknown()).optional(),
});

export const deleteBodySchema = z.strictObject({
  kind: z.enum(DELETABLE),
  id: recordIdSchema,
});

const nullable = <T extends z.ZodType>(s: T) => s.nullable().optional();
export const dayBodySchema = z.strictObject({
  athleteId: recordIdSchema,
  date: isoDateSchema,
  /** A value sets the field, null clears it, absent leaves it as it is. */
  values: z.strictObject({
    bodyweight: nullable(weightSchema),
    calories: nullable(z.number()),
    protein: nullable(z.number()),
    carbs: nullable(z.number()),
    fat: nullable(z.number()),
    steps: nullable(z.number()),
    inclineWalk: nullable(z.object({ done: z.boolean(), minutes: z.number().optional() })),
    sleepHours: nullable(z.number()),
    note: nullable(textSchema(500)),
  }),
});

const withAthlete = new Set<Kind>(['block', 'meet', 'note', 'idea', 'target', 'session']);

async function requireAthlete(store: RecordStore, athleteId: unknown): Promise<void> {
  if (typeof athleteId !== 'string' || !(await store.get('athlete', athleteId, athleteSchema))) {
    throw new EditError(422, 'That athlete does not exist.');
  }
}

/** Every exercise a session's entries or a block's prescriptions point at must exist. */
async function requireExercises(store: RecordStore, record: unknown): Promise<void> {
  const r = record as {
    entries?: { exerciseId: string }[];
    days?: { items: { exerciseId: string }[] }[];
  };
  const ids = new Set([
    ...(r.entries ?? []).map((e) => e.exerciseId),
    ...(r.days ?? []).flatMap((d) => d.items.map((i) => i.exerciseId)),
  ]);
  if (ids.size === 0) return;
  const found = await store.getMany('exercise', [...ids], exerciseSchema);
  if (found.size !== ids.size) throw new EditError(422, 'That exercise no longer exists.');
}

/** Create (no id) or replace a record. Returns its id. */
export async function saveRecord(
  store: RecordStore,
  body: z.infer<typeof saveBodySchema>,
  now: Date,
): Promise<string> {
  const { kind } = body;
  const id = body.id ?? randomUUID();
  const schema: z.ZodType = KIND_SCHEMAS[kind];
  const existing = body.id ? await store.get(kind, body.id, schema) : null;
  if (body.id && !existing) throw new EditError(404, 'That record no longer exists.');
  if (existing && body.expected && canonical(existing) !== canonical(body.expected)) {
    throw new EditError(
      409,
      'This was changed somewhere else since you opened it, so your change wasn’t saved.',
    );
  }
  let data: Record<string, unknown> = { ...body.data };
  if (kind === 'session') {
    const previous = existing as { createdAt?: string } | null;
    data = { ...data, createdAt: previous?.createdAt ?? now.toISOString() };
  }
  if (kind === 'note' || kind === 'idea') {
    const previous = existing as { createdAt?: string } | null;
    data = { ...data, createdAt: previous?.createdAt ?? now.toISOString() };
  }
  if (withAthlete.has(kind)) await requireAthlete(store, data['athleteId']);
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new EditError(422, 'Some fields are missing or invalid.');
  if (kind === 'session' || kind === 'block') await requireExercises(store, parsed.data);
  const value = parsed.data as { date?: string };
  await store.put(kind, {
    id,
    data: value,
    ...(kind === 'session' && value.date ? { month: value.date.slice(0, 7) } : {}),
  });
  return id;
}

export async function deleteRecord(
  store: RecordStore,
  body: z.infer<typeof deleteBodySchema>,
): Promise<void> {
  await store.delete(body.kind, [body.id]);
}

export const mergeBodySchema = z.strictObject({
  from: recordIdSchema,
  into: recordIdSchema,
});

/**
 * One exercise logged under two names: every session entry and plan line of `from` moves to
 * `into`, `from`'s name and aliases become aliases of `into`, and `from` is removed. Sessions and
 * blocks are written first and the exercise removed last, so a merge cut short can be run again
 * to finish. A report's applied change keeps its old snapshot: undoing it is refused once the day
 * has changed, as it has here.
 */
export async function mergeExercise(
  store: RecordStore,
  body: z.infer<typeof mergeBodySchema>,
): Promise<{ sessions: number; blocks: number }> {
  if (body.from === body.into)
    throw new EditError(422, 'Choose a different exercise to merge into.');
  const found = await store.getMany('exercise', [body.from, body.into], exerciseSchema);
  const from = found.get(body.from);
  const into = found.get(body.into);
  if (!from || !into) throw new EditError(404, 'That exercise no longer exists.');

  const swap = <T extends { exerciseId: string }>(x: T): T =>
    x.exerciseId === body.from ? { ...x, exerciseId: body.into } : x;
  const sessions = [];
  for await (const r of store.scan('session', sessionSchema)) {
    if (!r.data.entries.some((e) => e.exerciseId === body.from)) continue;
    sessions.push({
      id: r.id,
      data: { ...r.data, entries: r.data.entries.map(swap) },
      month: r.data.date.slice(0, 7),
    });
  }
  const blocks = [];
  for await (const r of store.scan('block', blockSchema)) {
    if (!r.data.days.some((d) => d.items.some((i) => i.exerciseId === body.from))) continue;
    blocks.push({
      id: r.id,
      data: { ...r.data, days: r.data.days.map((d) => ({ ...d, items: d.items.map(swap) })) },
    });
  }
  await store.putMany('session', sessions);
  await store.putMany('block', blocks);

  const seen = new Set([nameKey(into.name)]);
  const aliases: string[] = [];
  for (const n of [...into.aliases, from.name, ...from.aliases]) {
    if (seen.has(nameKey(n))) continue;
    seen.add(nameKey(n));
    aliases.push(n);
  }
  await store.put('exercise', { id: body.into, data: { ...into, aliases: aliases.slice(0, 20) } });
  await store.delete('exercise', [body.from]);
  return { sessions: sessions.length, blocks: blocks.length };
}

export function dayId(athleteId: string, date: string): string {
  return `day_${athleteId}_${date}`;
}

/** Merge values into one person's daily log for a date. Returns the saved log. */
export async function saveDay(
  store: RecordStore,
  body: z.infer<typeof dayBodySchema>,
  now: Date,
): Promise<DayLog> {
  if (body.date > todayIn(now)) throw new EditError(422, 'Daily logs are for today or earlier.');
  await requireAthlete(store, body.athleteId);
  const id = dayId(body.athleteId, body.date);
  const existing = await store.get('day', id, dayLogSchema);
  let merged: Record<string, unknown> = {
    ...(existing ?? { athleteId: body.athleteId, date: body.date, firstEntered: {} }),
  };
  const firstEntered: Record<string, string> = { ...(existing?.firstEntered ?? {}) };
  for (const [key, value] of Object.entries(body.values)) {
    if (value === undefined) continue;
    if (value === null) {
      // Clearing keeps the first-entered time: re-entering later can't restart the window.
      merged = Object.fromEntries(Object.entries(merged).filter(([k]) => k !== key));
      continue;
    }
    merged[key] = value;
    if ((DAY_FIELDS as readonly string[]).includes(key) && !firstEntered[key]) {
      firstEntered[key] = now.toISOString();
    }
  }
  merged['firstEntered'] = firstEntered;
  const parsed = dayLogSchema.safeParse(merged);
  if (!parsed.success) throw new EditError(422, 'Some fields are missing or invalid.');
  await store.put('day', { id, data: parsed.data, month: body.date.slice(0, 7) });
  return parsed.data;
}
