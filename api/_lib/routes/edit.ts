/**
 * POST /api/edit/:action (session and same-origin required). For now: `import`, the upload of an
 * import file made by `npm run import:sheets`. Later phases add the other edits here.
 */
import { importBundleSchema } from '../../../src/lib/importBundle.js';
import {
  errors,
  failed,
  hasAllowedOrigin,
  hasValidSession,
  json,
  parseJsonBody,
  withErrorHandling,
  type Handler,
} from '../http.js';
import { applyImport } from '../importer.js';
import { log } from '../log.js';
import type { RecordStore } from '../store.js';

/** Vercel accepts request bodies up to 4.5 MB; an import of a year of training is ~0.5 MB. */
export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;

export interface EditDeps {
  config: { sessionSecret: Uint8Array; allowedOrigins: readonly string[] };
  store: RecordStore;
  now: () => Date;
}

export function makeEditHandler(deps: EditDeps): Handler {
  const session = { sessionSecret: deps.config.sessionSecret, store: deps.store, now: deps.now };
  return withErrorHandling('edit', async (req) => {
    if (req.method !== 'POST') return errors.method('POST');
    if (!hasAllowedOrigin(req, deps.config.allowedOrigins)) return errors.badOrigin();
    if (!(await hasValidSession(req, session))) return errors.unauthorized();
    const action = new URL(req.url).searchParams.get('action');

    if (action === 'import') {
      const body = await parseJsonBody(req, importBundleSchema, IMPORT_MAX_BYTES);
      if (failed(body)) return body.response;
      const result = await applyImport(deps.store, body.data);
      // Counts only: never names, dates or training data in logs.
      log.info('import.applied', {
        athleteCreated: result.athleteCreated,
        exercisesCreated: result.exercisesCreated,
        blocks: result.blocks,
        sessions: result.sessions,
        meets: result.meets,
      });
      return json(200, result);
    }

    return errors.notFound();
  });
}
