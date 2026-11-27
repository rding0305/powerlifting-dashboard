/**
 * Vercel entry for GET /api/data/:action (session required). Logic and tests: _lib/routes/data.ts.
 */
import { getContext } from './_lib/context.js';
import { errors, type Handler } from './_lib/http.js';
import { errorFields, log } from './_lib/log.js';
import { makeDataHandler } from './_lib/routes/data.js';

let handler: Handler | undefined;

async function handle(req: Request): Promise<Response> {
  try {
    if (!handler) {
      const ctx = await getContext();
      handler = makeDataHandler({
        config: {
          sessionSecret: ctx.env.sessionSecret,
          pushPublicKey: ctx.env.push?.publicKey ?? null,
        },
        store: ctx.store,
        now: ctx.now,
        problems: ctx.problems,
      });
    }
  } catch (error) {
    log.error('startup.failed', { route: 'data', ...errorFields(error) });
    return errors.internal();
  }
  return handler(req);
}

export const GET = handle;
export const POST = handle;
