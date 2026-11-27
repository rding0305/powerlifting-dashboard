/**
 * GET /api/remind: the morning workout reminders (spec part 7). Called only by Vercel's cron,
 * which sends `Authorization: Bearer $CRON_SECRET`; anything else is refused.
 */
import { errors, json, withErrorHandling, type Handler } from '../http.js';
import { log } from '../log.js';
import { cronAuthorized, sendReminders, type Sender } from '../push.js';
import type { RecordStore } from '../store.js';

export interface RemindDeps {
  cronSecret: string | null;
  store: RecordStore;
  now: () => Date;
  /** Null when the push keys aren't set up. */
  send: Sender | null;
}

export function makeRemindHandler(deps: RemindDeps): Handler {
  return withErrorHandling('remind', async (req) => {
    if (req.method !== 'GET') return errors.method('GET');
    if (!deps.cronSecret || !cronAuthorized(req, deps.cronSecret)) return errors.unauthorized();
    if (!deps.send) return json(503, { error: 'Reminders are not set up.' });
    const result = await sendReminders(deps.store, deps.now(), deps.send);
    // Counts only: never names, plans or push addresses in logs.
    log.info('remind.sent', { ...result });
    return json(200, result);
  });
}
