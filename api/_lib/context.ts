/**
 * Production wiring: builds the shared dependencies (config, keyring, encrypted store, counters)
 * from process.env once per warm function instance. Tests construct these directly instead.
 */
import { loadKeyring, type Keyring } from './crypto.js';
import { parseServerEnv, type ServerEnv } from './env.js';
import { getDb, MongoBackend } from './mongoBackend.js';
import { setProblemSink } from './http.js';
import { MongoProblems, type ProblemLog } from './problems.js';
import { MongoCounters, type Counters } from './rateLimit.js';
import { RecordStore } from './store.js';

export interface AppContext {
  env: ServerEnv;
  ring: Keyring;
  store: RecordStore;
  counters: Counters;
  problems: ProblemLog;
  now: () => Date;
}

let cached: Promise<AppContext> | undefined;

async function build(): Promise<AppContext> {
  const env = parseServerEnv(process.env);
  const ring = loadKeyring(process.env);
  const db = await getDb(env.mongoUri, env.mongoDb);
  const now = () => new Date();
  const problems = new MongoProblems(db);
  setProblemSink((p) => problems.record(p));
  return {
    env,
    ring,
    store: new RecordStore(new MongoBackend(db), ring, now),
    counters: new MongoCounters(db),
    problems,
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
