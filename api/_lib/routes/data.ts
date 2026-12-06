/**
 * GET /api/data/:action (session required). Reads, decrypted and validated:
 *  - base: athletes, exercises, blocks, meets, notes and targets (small; the app loads them once),
 *    plus `status`: when the last backup was downloaded and server problems in the last 7 days,
 *    and `push`: the public key phones sign up for reminders with (null when not set up);
 *  - sessions?from=YYYY-MM&to=YYYY-MM and days?from&to: logged sessions and daily logs by month
 *    (the plaintext `month` field lets the database filter without decrypting);
 *  - reports?athleteId: one athlete's Review reports, newest first.
 */
import { z } from 'zod';
import { addMonths } from '../../../src/lib/dates.js';
import { monthSchema, recordIdSchema } from '../../../src/lib/commonSchemas.js';
import { errors, hasValidSession, json, withErrorHandling, type Handler } from '../http.js';
import { KIND_SCHEMAS } from '../kinds.js';
import { listReports } from '../reportOps.js';
import type { ProblemLog } from '../problems.js';
import { readLastBackupAt } from '../settings.js';
import type { Kind, RecordStore } from '../store.js';

/** At most this many months per request (a few years of history). */
export const MAX_MONTHS = 60;

export interface DataDeps {
  config: { sessionSecret: Uint8Array; pushPublicKey?: string | null };
  store: RecordStore;
  now: () => Date;
  /** Recent server problems for More (absent in tests that don't need them). */
  problems?: ProblemLog;
}

/** Problems shown: the last 7 days, at most 10. */
const PROBLEM_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const rangeSchema = z
  .object({ from: monthSchema, to: monthSchema })
  .refine((r) => r.from <= r.to, 'from after to');

function monthsBetween(from: string, to: string): string[] | null {
  const out: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) {
    out.push(m);
    if (out.length > MAX_MONTHS) return null;
  }
  return out;
}

async function all(store: RecordStore, kind: Kind, months?: string[]) {
  const schema: z.ZodType = KIND_SCHEMAS[kind];
  return store.list(kind, schema, months ? { months } : undefined);
}

export function makeDataHandler(deps: DataDeps): Handler {
  const session = { sessionSecret: deps.config.sessionSecret, store: deps.store, now: deps.now };
  return withErrorHandling('data', async (req) => {
    if (req.method !== 'GET') return errors.method('GET');
    if (!(await hasValidSession(req, session))) return errors.unauthorized();
    const url = new URL(req.url);
    const action = url.searchParams.get('action');

    if (action === 'base') {
      const [athletes, exercises, blocks, meets, notes, ideas, targets] = await Promise.all(
        (['athlete', 'exercise', 'block', 'meet', 'note', 'idea', 'target'] as const).map((k) =>
          all(deps.store, k),
        ),
      );
      const [lastBackupAt, problems] = await Promise.all([
        readLastBackupAt(deps.store),
        deps.problems?.since(new Date(deps.now().getTime() - PROBLEM_WINDOW_MS), 10) ?? [],
      ]);
      const status = {
        lastBackupAt,
        problems: problems.map((p) => ({ ...p, at: p.at.toISOString() })),
      };
      const push = deps.config.pushPublicKey ? { publicKey: deps.config.pushPublicKey } : null;
      return json(200, {
        athletes,
        exercises,
        blocks,
        meets,
        notes,
        ideas,
        targets,
        status,
        push,
      });
    }

    if (action === 'reports') {
      const athleteId = recordIdSchema.safeParse(url.searchParams.get('athleteId'));
      if (!athleteId.success) return errors.invalid();
      return json(200, { records: await listReports(deps.store, athleteId.data) });
    }

    if (action === 'sessions' || action === 'days') {
      const range = rangeSchema.safeParse({
        from: url.searchParams.get('from'),
        to: url.searchParams.get('to'),
      });
      if (!range.success) return errors.invalid();
      const months = monthsBetween(range.data.from, range.data.to);
      if (!months) return errors.invalid();
      const records = await all(deps.store, action === 'sessions' ? 'session' : 'day', months);
      return json(200, { records });
    }

    return errors.notFound();
  });
}
