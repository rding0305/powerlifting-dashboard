/**
 * What each record kind must decrypt to. Backups, restores and the export check every record
 * against these, so adding a kind to KINDS without a schema fails to compile.
 */
import { z } from 'zod';
import {
  athleteSchema,
  blockSchema,
  dayLogSchema,
  exerciseSchema,
  ideaSchema,
  meetSchema,
  noteSchema,
  pushRecordSchema,
  sessionSchema,
  targetSchema,
} from '../../src/lib/schemas.js';
import { reportRecordSchema } from '../../src/lib/reports.js';
import { backupStatusRecordSchema, settingsRecordSchema } from './settings.js';
import type { Kind } from './store.js';

export const KIND_SCHEMAS = {
  // The app settings record, or the record of when the last backup was made.
  settings: z.union([settingsRecordSchema, backupStatusRecordSchema]),
  athlete: athleteSchema,
  exercise: exerciseSchema,
  block: blockSchema,
  meet: meetSchema,
  note: noteSchema,
  idea: ideaSchema,
  target: targetSchema,
  session: sessionSchema,
  day: dayLogSchema,
  report: reportRecordSchema,
  // A phone that gets one person's workout reminders.
  push: pushRecordSchema,
} satisfies Record<Kind, z.ZodType>;
