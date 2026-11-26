/**
 * Applying an uploaded import file: find the athlete by name (or create them), match each
 * exercise to an existing one by name or alias (or create it), swap those ids into every block
 * and session, then write everything. Every record is validated again before it is stored.
 *
 * Safe to repeat: the same file gives the same ids, so a second upload (or a corrected file)
 * replaces what the first wrote instead of duplicating it.
 */
import { randomUUID } from 'node:crypto';
import { nameKey } from '../../src/lib/exerciseNames.js';
import { IMPORT_ATHLETE, type ImportBundle } from '../../src/lib/importBundle.js';
import {
  athleteSchema,
  blockSchema,
  exerciseSchema,
  meetSchema,
  sessionSchema,
  type Block,
  type Session,
} from '../../src/lib/schemas.js';
import type { RecordStore } from './store.js';

export interface ImportResult {
  athleteId: string;
  athleteCreated: boolean;
  exercisesCreated: number;
  exercisesMatched: number;
  blocks: number;
  sessions: number;
  meets: number;
}

export async function applyImport(store: RecordStore, bundle: ImportBundle): Promise<ImportResult> {
  const athletes = await store.list('athlete', athleteSchema);
  const wanted = bundle.athlete.name.trim().toLowerCase();
  const existing = athletes.find((a) => a.data.name.trim().toLowerCase() === wanted);
  const athleteId = existing?.id ?? randomUUID();
  if (!existing)
    await store.put('athlete', { id: athleteId, data: athleteSchema.parse(bundle.athlete) });

  // Exercises: match on any spelling either side knows.
  const known = await store.list('exercise', exerciseSchema);
  const byKey = new Map<string, string>();
  for (const e of known) {
    for (const n of [e.data.name, ...e.data.aliases]) byKey.set(nameKey(n), e.id);
  }
  const exerciseIds = new Map<string, string>();
  const toCreate: { id: string; data: ImportBundle['exercises'][number]['data'] }[] = [];
  for (const e of bundle.exercises) {
    const match = [e.data.name, ...e.data.aliases].map((n) => byKey.get(nameKey(n))).find(Boolean);
    if (match) exerciseIds.set(e.id, match);
    else {
      // Never let a file's id overwrite a different exercise that already has it.
      const id = known.some((k) => k.id === e.id) ? randomUUID() : e.id;
      exerciseIds.set(e.id, id);
      toCreate.push({ id, data: exerciseSchema.parse(e.data) });
      for (const n of [e.data.name, ...e.data.aliases]) byKey.set(nameKey(n), id);
    }
  }
  const ex = (id: string) => {
    const mapped = exerciseIds.get(id);
    if (!mapped) throw new Error('The import file names an exercise it does not include.');
    return mapped;
  };

  const blocks = bundle.blocks.map(({ id, data }) => {
    if (data.athleteId !== IMPORT_ATHLETE) throw new Error('Unexpected athlete in import file.');
    const block: Block = {
      ...data,
      athleteId,
      days: data.days.map((d) => ({
        ...d,
        items: d.items.map((p) => ({ ...p, exerciseId: ex(p.exerciseId) })),
      })),
    };
    return { id, data: blockSchema.parse(block) };
  });
  const sessions = bundle.sessions.map(({ id, data }) => {
    if (data.athleteId !== IMPORT_ATHLETE) throw new Error('Unexpected athlete in import file.');
    const session: Session = {
      ...data,
      athleteId,
      entries: data.entries.map((e) => ({ ...e, exerciseId: ex(e.exerciseId) })),
    };
    return { id, data: sessionSchema.parse(session), month: data.date.slice(0, 7) };
  });
  const meets = bundle.meets.map(({ id, data }) => ({
    id,
    data: meetSchema.parse({ ...data, athleteId }),
  }));

  // Everything above is validated before anything below is written.
  await store.putMany('exercise', toCreate);
  await store.putMany('meet', meets);
  await store.putMany('block', blocks);
  for (let i = 0; i < sessions.length; i += 500) {
    await store.putMany('session', sessions.slice(i, i + 500));
  }
  return {
    athleteId,
    athleteCreated: !existing,
    exercisesCreated: toCreate.length,
    exercisesMatched: bundle.exercises.length - toCreate.length,
    blocks: blocks.length,
    sessions: sessions.length,
    meets: meets.length,
  };
}
