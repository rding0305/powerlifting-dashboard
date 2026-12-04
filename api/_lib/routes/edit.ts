/**
 * POST /api/edit/:action (session and same-origin required):
 *  - import: an import file made by `npm run import:sheets`;
 *  - save { kind, id?, data }: create or replace an athlete, exercise, block, meet, note, target
 *    or session;
 *  - delete { kind, id }: a block, meet, note, target, session or daily log;
 *  - merge-exercise { from, into }: one exercise logged under two names becomes one;
 *  - day { athleteId, date, values }: merge into one person's daily log;
 *  - report { athleteId, upload }: a report written from a facts bundle (checked, then saved);
 *  - review { op, reportId, … }: a decision, an answer, or applying or undoing a change;
 *  - push-on { athleteId, subscription } / push-off { endpoint }: a phone starts or stops getting
 *    one person's workout reminders.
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
import {
  dayBodySchema,
  deleteBodySchema,
  deleteRecord,
  EditError,
  mergeBodySchema,
  mergeExercise,
  saveBodySchema,
  saveDay,
  saveRecord,
} from '../edits.js';
import { applyImport } from '../importer.js';
import {
  REPORT_MAX_BYTES,
  reviewBodySchema,
  reviewReport,
  uploadBodySchema,
  uploadReport,
} from '../reportOps.js';
import { log } from '../log.js';
import { pushOffBodySchema, pushOnBodySchema, subscribePush, unsubscribePush } from '../push.js';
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

    try {
      if (action === 'save') {
        const body = await parseJsonBody(req, saveBodySchema, SAVE_MAX_BYTES);
        if (failed(body)) return body.response;
        const id = await saveRecord(deps.store, body.data, deps.now());
        log.info('edit.saved', { kind: body.data.kind, created: body.data.id === undefined });
        return json(200, { id });
      }
      if (action === 'delete') {
        const body = await parseJsonBody(req, deleteBodySchema);
        if (failed(body)) return body.response;
        await deleteRecord(deps.store, body.data);
        log.info('edit.deleted', { kind: body.data.kind });
        return json(200, { ok: true });
      }
      if (action === 'merge-exercise') {
        const body = await parseJsonBody(req, mergeBodySchema);
        if (failed(body)) return body.response;
        const result = await mergeExercise(deps.store, body.data);
        // Counts only: never names or training data in logs.
        log.info('edit.merged', result);
        return json(200, result);
      }
      if (action === 'report') {
        const body = await parseJsonBody(req, uploadBodySchema, REPORT_MAX_BYTES);
        if (failed(body)) return body.response;
        const result = await uploadReport(deps.store, body.data, deps.now());
        log.info('report.uploaded', {
          kind: body.data.upload.report.kind,
          unverified: result.unverified.length,
        });
        return json(200, result);
      }
      if (action === 'review') {
        const body = await parseJsonBody(req, reviewBodySchema);
        if (failed(body)) return body.response;
        await reviewReport(deps.store, body.data, deps.now());
        log.info('report.reviewed', { op: body.data.op });
        return json(200, { ok: true });
      }
      if (action === 'push-on') {
        const body = await parseJsonBody(req, pushOnBodySchema);
        if (failed(body)) return body.response;
        await subscribePush(deps.store, body.data, deps.now());
        log.info('push.on', {});
        return json(200, { ok: true });
      }
      if (action === 'push-off') {
        const body = await parseJsonBody(req, pushOffBodySchema);
        if (failed(body)) return body.response;
        await unsubscribePush(deps.store, body.data);
        log.info('push.off', {});
        return json(200, { ok: true });
      }
      if (action === 'day') {
        const body = await parseJsonBody(req, dayBodySchema);
        if (failed(body)) return body.response;
        const day = await saveDay(deps.store, body.data, deps.now());
        log.info('edit.day', {});
        return json(200, { day });
      }
    } catch (error) {
      if (error instanceof EditError) return json(error.status, { error: error.message });
      throw error;
    }

    return errors.notFound();
  });
}

/** A block of 20 weeks × 7 days of prescriptions is the largest record (~150 KB). */
export const SAVE_MAX_BYTES = 512 * 1024;
