/** Primitive Zod schemas shared by the browser and the API. */
import { z } from 'zod';
import { isIsoDate, isMonth } from './dates.js';

export const isoDateSchema = z.string().refine(isIsoDate, 'Expected a YYYY-MM-DD date');

export const monthSchema = z.string().refine(isMonth, 'Expected a YYYY-MM month');

/** Ids the app generates (crypto.randomUUID) or fixed ids like "settings". */
export const recordIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

// Control characters other than tab and newline (which notes may legitimately contain).
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const DISALLOWED_CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/;

/** Free text: trimmed, at most `max` characters, no control characters. */
export const textSchema = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((s) => !DISALLOWED_CONTROL.test(s), 'Contains control characters');

/** A short name: 1–60 characters. */
export const nameSchema = textSchema(60).pipe(z.string().min(1));

export const UNITS = ['lb', 'kg'] as const;
export const unitSchema = z.enum(UNITS);
export type Unit = z.infer<typeof unitSchema>;

/** A weight as entered, with its unit. Converted only for maths and display. */
export const weightSchema = z.strictObject({
  value: z.number().min(0).max(2000),
  unit: unitSchema,
});
export type Weight = z.infer<typeof weightSchema>;
