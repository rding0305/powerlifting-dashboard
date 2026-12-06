/**
 * The JSON export: every athlete, exercise, block, meet, note, parked idea, target, logged session
 * and daily log, decrypted and
 * readable, streamed as one JSON document (sessions one at a time, so it keeps working as history
 * grows). App settings (the session epoch) and phones' push addresses are left out: they mean
 * nothing outside the app.
 */
import type { z } from 'zod';
import { KIND_SCHEMAS } from './kinds.js';
import { KINDS, type Kind, type RecordStore } from './store.js';

export const EXPORT_FORMAT = 'powerlifting-export';

/** Kinds in the export, in order; settings and push addresses are internal. */
export const EXPORT_KINDS = KINDS.filter(
  (k): k is Exclude<Kind, 'settings' | 'push'> => k !== 'settings' && k !== 'push',
);

/** Streams `"name":[item,item,…]` for a JSON array, one element at a time. */
async function* array<T>(name: string, items: AsyncIterable<T>): AsyncGenerator<string> {
  yield `${JSON.stringify(name)}:[`;
  let first = true;
  for await (const item of items) {
    yield `${first ? '' : ','}\n${JSON.stringify(item)}`;
    first = false;
  }
  yield '\n]';
}

async function* records(store: RecordStore, kind: Exclude<Kind, 'settings' | 'push'>) {
  const schema: z.ZodType = KIND_SCHEMAS[kind];
  for await (const { id, data } of store.scan(kind, schema)) {
    yield { id, ...(data as Record<string, unknown>) };
  }
}

export async function* exportChunks(store: RecordStore, now: Date): AsyncGenerator<string> {
  yield `{"format":${JSON.stringify(EXPORT_FORMAT)},"version":1,"exportedAt":${JSON.stringify(now.toISOString())},`;
  yield '"notes":"Each weight keeps the unit it was entered in. Rep times are concentric seconds."';
  for (const kind of EXPORT_KINDS) {
    yield ',';
    yield* array(kind, records(store, kind));
  }
  yield '}\n';
}
