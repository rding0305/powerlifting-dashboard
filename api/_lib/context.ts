/**
 * Production wiring: builds the shared dependencies (config, keyring, encrypted store, counters)
 * from process.env once per warm function instance. Tests construct these directly instead.
 */
import { loadKeyring, type Keyring } from './crypto.js';
import { parseServerEnv, type ServerEnv } from './env.js';
import { getDb, MongoBackend } from './mongoBackend.js';
import { MongoCounters, type Counters } from './rateLimit.js';
import { RecordStore } from './store.js';

export interface AppContext {
  env: ServerEnv;
  ring: Keyring;
  store: RecordStore;
  counters: Counters;
  now: () => Date;
}

let cached: Promise<AppContext> | undefined;

async function build(): Promise<AppContext> {
  const env = parseServerEnv(process.env);
  const ring = loadKeyring(process.env);
  const db = await getDb(env.mongoUri, env.mongoDb);
  const now = () => new Date();
  return {
    env,
    ring,
    store: new RecordStore(new MongoBackend(db), ring, now),
    counters: new MongoCounters(db),
    now,
  };
}

export function getContext(): Promise<AppContext> {
  if (!cached) {
    cached = build();
    // A failed build (bad env, Atlas down) is retried on the next request.
    cached.catch(() => {
      cached = undefined;
    });
  }
  return cached;
}
