/**
 * Vercel entry for POST /api/edit/:action (session and same-origin required).
 * Logic and tests: _lib/routes/edit.ts.
 */
import { getContext } from './_lib/context.js';
import { errors, type Handler } from './_lib/http.js';
import { errorFields, log } from './_lib/log.js';
import { makeEditHandler } from './_lib/routes/edit.js';

let handler: Handler | undefined;

async function handle(req: Request): Promise<Response> {
  try {
    if (!handler) {
      const ctx = await getContext();
      handler = makeEditHandler({
        config: { sessionSecret: ctx.env.sessionSecret, allowedOrigins: ctx.env.allowedOrigins },
        store: ctx.store,
        now: ctx.now,
      });
    }
  } catch (error) {
    log.error('startup.failed', { route: 'edit', ...errorFields(error) });
    return errors.internal();
  }
  return handler(req);
}

export const GET = handle;
export const POST = handle;
