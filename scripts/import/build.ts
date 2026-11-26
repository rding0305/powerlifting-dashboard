/** Workbooks in, one import bundle and the review rows out. */
import type { Unit } from '../../src/lib/commonSchemas.js';
import type { z } from 'zod';
import { importBundleSchema, type ImportBundle } from '../../src/lib/importBundle.js';
import { blockSchema, exerciseSchema, meetSchema, sessionSchema } from '../../src/lib/schemas.js';
import { importBlockSheet } from './blockSheet.js';
import { ImportContext } from './context.js';
import { importPastData } from './pastData.js';
import type { RowReport } from './report.js';
import { readWorkbook } from './xlsx.js';

export interface BuildOptions {
  athleteName: string;
  unit: Unit;
  /** Days after this are planned only. */
  today: string;
  createdAt: string;
}

export function buildImport(
  files: { name: string; buffer: Buffer }[],
  o: BuildOptions,
): { bundle: ImportBundle; reports: RowReport[] } {
  const ctx = new ImportContext(o.today, o.unit);
  const blocks: ImportBundle['blocks'] = [];
  const sessions: ImportBundle['sessions'] = [];
  const blockSessions: ReturnType<typeof importBlockSheet>['sessions'] = [];
  const meets: ImportBundle['meets'] = [];
  for (const file of files) {
    for (const sheet of readWorkbook(file.buffer)) {
      if (/^past data/i.test(sheet.name)) {
        sessions.push(...importPastData(ctx, file.name, sheet, o.createdAt));
        continue;
      }
      const r = importBlockSheet(ctx, file.name, sheet, o.createdAt);
      if (r.block) blocks.push(r.block);
      blockSessions.push(...r.sessions);
      meets.push(...r.meets);
    }
  }
  // Two blocks on the same past date (a new block planned over the old one's last week): keep the
  // day with recorded effort; the other was only planned.
  for (const s of blockSessions) {
    const rivals = blockSessions.filter((o) => o !== s && o.data.date === s.data.date);
    if (!s.evidence && rivals.some((o) => o.evidence)) {
      ctx.report({
        ...s.source,
        text: s.data.date,
        status: 'note',
        result: `Day ${s.data.date} stays planned only: another block has your RPE or rep times that day.`,
        reasons: [],
      });
      continue;
    }
    if (!s.evidence) {
      ctx.report({
        ...s.source,
        text: s.data.date,
        status: 'guessed',
        result: `Day ${s.data.date} imported as done.`,
        reasons: [
          'Please check: nothing in the RPE or Velocity column this day, so these may be the planned numbers rather than what was done. Remove the session in the app if it was not done.',
        ],
      });
    }
    sessions.push({ id: s.id, data: s.data });
  }
  // A block none of whose days were kept as done hasn't started: it's a draft, not active.
  for (const b of blocks) {
    const started = sessions.some((s) => s.data.planned?.blockId === b.id);
    if (!started && b.data.status === 'active') b.data = { ...b.data, status: 'draft' };
  }

  // One record the schema refuses is reported and left out; it never stops the whole import.
  const keep = <I extends { id: string; data: unknown }>(
    kind: string,
    schema: z.ZodType,
    items: I[],
  ): I[] =>
    items.filter((item) => {
      const r = schema.safeParse(item.data);
      if (!r.success) {
        ctx.report({
          file: '',
          sheet: '',
          cell: item.id,
          text: kind,
          status: 'unplaced',
          result: `A ${kind} was left out.`,
          reasons: r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).slice(0, 5),
        });
      }
      return r.success;
    });
  const bundle = importBundleSchema.parse({
    format: 'powerlifting-import',
    version: 1,
    createdAt: o.createdAt,
    athlete: { name: o.athleteName, unit: o.unit, timedRep: 'last', archived: false },
    exercises: keep('exercise', exerciseSchema, [...ctx.exercises.values()]),
    blocks: keep('block', blockSchema, blocks),
    sessions: keep('session', sessionSchema, sessions).sort((a, b) =>
      a.data.date.localeCompare(b.data.date),
    ),
    meets: keep('meet', meetSchema, meets),
  });
  return { bundle, reports: ctx.reports };
}
