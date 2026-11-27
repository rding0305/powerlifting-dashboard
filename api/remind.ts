/**
 * Vercel entry for GET /api/remind (Vercel cron only, with the cron secret).
 * Logic and tests: _lib/routes/remind.ts and _lib/push.ts.
 */
import { getContext } from './_lib/context.js';
import { errors, type Handler } from './_lib/http.js';
import { errorFields, log } from './_lib/log.js';
import { webPushSender } from './_lib/push.js';
import { makeRemindHandler } from './_lib/routes/remind.js';

let handler: Handler | undefined;

async function handle(req: Request): Promise<Response> {
  try {
    if (!handler) {
      const ctx = await getContext();
      handler = makeRemindHandler({
        cronSecret: ctx.env.cronSecret,
        store: ctx.store,
        now: ctx.now,
        send: ctx.env.push ? webPushSender(ctx.env.push, ctx.env.publicOrigin) : null,
      });
    }
  } catch (error) {
    log.error('startup.failed', { route: 'remind', ...errorFields(error) });
    return errors.internal();
  }
  return handler(req);
}

export const GET = handle;
