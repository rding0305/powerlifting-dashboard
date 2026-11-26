/**
 * The import file (`npm run import:sheets` writes it; More → Import uploads it). It carries
 * ordinary records with two placeholders the server resolves: every `athleteId` is IMPORT_ATHLETE
 * (the named athlete, found by name or created), and exercise ids are the bundle's own (each
 * exercise is matched to an existing one by name or alias, or created). Record ids are derived
 * from where each thing sits in the sheets, so uploading a corrected file replaces, not duplicates.
 */
import { z } from 'zod';
import { recordIdSchema } from './commonSchemas.js';
import {
  athleteSchema,
  blockSchema,
  exerciseSchema,
  meetSchema,
  sessionSchema,
} from './schemas.js';

export const IMPORT_ATHLETE = 'import-athlete';

const entry = <T extends z.ZodType>(schema: T) =>
  z.strictObject({ id: recordIdSchema, data: schema });

export const importBundleSchema = z.strictObject({
  format: z.literal('powerlifting-import'),
  version: z.literal(1),
  createdAt: z.iso.datetime(),
  athlete: athleteSchema,
  exercises: z.array(entry(exerciseSchema)).max(500),
  blocks: z.array(entry(blockSchema)).max(200),
  sessions: z.array(entry(sessionSchema)).max(5000),
  meets: z.array(entry(meetSchema)).max(100),
});
export type ImportBundle = z.infer<typeof importBundleSchema>;
