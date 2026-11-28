/**
 * Reports on the server: gathering a facts bundle, taking an upload (checked against the facts and
 * the live plan), and Review's writes: decisions on steps, answers to set questions, and applying
 * or undoing a suggested change. Apply never touches a planned day that has a logged session, nor
 * a finished block; every apply records the day before and after so it can be undone.
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { isoDateSchema, recordIdSchema, textSchema } from '../../src/lib/commonSchemas.js';
import { addMonths, monthOf, todayIn } from '../../src/lib/dates.js';
import { addDays, weekStart } from '../../src/lib/days.js';
import { blockEnd } from '../../src/lib/planEdit.js';
import {
  applyChange,
  canonical,
  changeTarget,
  describeChange,
  undoChange,
  type ChangeContext,
} from '../../src/lib/reportChanges.js';
import { buildFacts, type BlockFacts, type WeeklyFacts } from '../../src/lib/reportFacts.js';
import {
  reportProblems,
  reportRecordSchema,
  replacedBy,
  reportUploadSchema,
  setIdSchema,
  unknownExercises,
  unverifiedNumbers,
  type ReportChange,
  type ReportRecord,
} from '../../src/lib/reports.js';
import {
  athleteSchema,
  blockSchema,
  dayLogSchema,
  exerciseSchema,
  meetSchema,
  noteSchema,
  targetSchema,
  sessionSchema,
  type Block,
  type Exercise,
} from '../../src/lib/schemas.js';
import { EditError } from './edits.js';
import type { RecordStore } from './store.js';

/** Months of sessions and daily logs a bundle reads: two years up to this month. */
const FACTS_MONTHS = 24;

export const factsQuerySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('weekly'), athleteId: recordIdSchema, week: isoDateSchema }),
  z.object({ kind: z.literal('block'), athleteId: recordIdSchema, blockId: recordIdSchema }),
]);
export type FactsQuery = z.infer<typeof factsQuerySchema>;

const monthsUpTo = (today: string, n: number) =>
  Array.from({ length: n }, (_, i) => addMonths(monthOf(today), -i));

async function athleteOr404(store: RecordStore, id: string) {
  const athlete = await store.get('athlete', id, athleteSchema);
  if (!athlete) throw new EditError(404, 'That athlete does not exist.');
  return athlete;
}

async function reportsOf(store: RecordStore, athleteId: string) {
  return (await store.list('report', reportRecordSchema)).filter(
    (r) => r.data.athleteId === athleteId,
  );
}

/** One athlete's reports, newest period first (at most 30), for Review. */
export async function listReports(store: RecordStore, athleteId: string) {
  return (await reportsOf(store, athleteId))
    .sort(
      (a, b) =>
        b.data.period.to.localeCompare(a.data.period.to) ||
        b.data.createdAt.localeCompare(a.data.createdAt),
    )
    .slice(0, 30);
}

/** The facts bundle for one athlete's week or block. */
export async function gatherFacts(
  store: RecordStore,
  q: FactsQuery,
  now: Date,
): Promise<{ facts: WeeklyFacts | BlockFacts; name: string }> {
  const today = todayIn(now);
  const athlete = await athleteOr404(store, q.athleteId);
  const months = monthsUpTo(today, FACTS_MONTHS);
  const [exercises, blocks, meets, notes, targets, sessions, days, reports] = await Promise.all([
    store.list('exercise', exerciseSchema),
    store.list('block', blockSchema),
    store.list('meet', meetSchema),
    store.list('note', noteSchema),
    store.list('target', targetSchema),
    store.list('session', sessionSchema, { months }),
    store.list('day', dayLogSchema, { months }),
    reportsOf(store, q.athleteId),
  ]);
  const mine = <R extends { data: { athleteId: string } }>(list: R[]): R[] =>
    list.filter((r) => r.data.athleteId === q.athleteId);
  const myBlocks = mine(blocks);
  const base = {
    today,
    now,
    athlete: { id: q.athleteId, data: athlete },
    exercises,
    blocks: myBlocks,
    meets: mine(meets),
    notes: mine(notes).map((n) => n.data),
    targets: mine(targets),
    sessions: mine(sessions),
    days: mine(days).map((d) => d.data),
  };
  const newest = (list: typeof reports) =>
    [...list].sort((a, b) => b.data.period.to.localeCompare(a.data.period.to))[0] ?? null;

  if (q.kind === 'weekly') {
    const week = weekStart(q.week);
    if (week > weekStart(today)) throw new EditError(422, 'That week hasn’t started yet.');
    const lastReport = newest(
      reports.filter((r) => r.data.content.kind === 'weekly' && r.data.period.to < week),
    );
    // The block review in force that week: the newest written by its Sunday (Pacific).
    const sunday = addDays(week, 6);
    const blockReview =
      reports
        .filter(
          (r) => r.data.content.kind === 'block' && todayIn(new Date(r.data.createdAt)) <= sunday,
        )
        .sort((a, b) => b.data.createdAt.localeCompare(a.data.createdAt))[0] ?? null;
    return {
      facts: buildFacts({ ...base, kind: 'weekly', week, lastReport, blockReview }),
      name: athlete.name,
    };
  }

  const block = myBlocks.find((b) => b.id === q.blockId);
  if (!block) throw new EditError(404, 'That block does not exist.');
  if (block.data.startDate > today) throw new EditError(422, 'That block hasn’t started yet.');
  const end = blockEnd(block.data);
  // The newest review of this block (its answers are facts now), else the last block's.
  const sameBlock = reports
    .filter((r) => r.data.content.kind === 'block' && r.data.blockId === block.id)
    .sort((a, b) => b.data.createdAt.localeCompare(a.data.createdAt))[0];
  const lastReport =
    sameBlock ??
    newest(
      reports.filter(
        (r) => r.data.content.kind === 'block' && r.data.period.from < block.data.startDate,
      ),
    );
  const blockReports = reports
    .filter(
      (r) =>
        r.data.content.kind === 'weekly' &&
        r.data.period.to >= block.data.startDate &&
        r.data.period.from < end,
    )
    .sort((a, b) => a.data.period.from.localeCompare(b.data.period.from));
  return {
    facts: buildFacts({ ...base, kind: 'block', blockId: block.id, lastReport, blockReports }),
    name: athlete.name,
  };
}

// ---------------------------------------------------------------- upload

/** Vercel accepts request bodies up to 4.5 MB; a block's facts with its set log are ~0.3 MB. */
export const REPORT_MAX_BYTES = 4 * 1024 * 1024;

export const uploadBodySchema = z.object({
  athleteId: recordIdSchema,
  upload: reportUploadSchema,
});

const factsExtrasSchema = z
  .object({ block: z.object({ id: recordIdSchema }).loose().nullable().optional() })
  .loose();

async function changeContext(store: RecordStore, unit: 'lb' | 'kg'): Promise<ChangeContext> {
  const exercises = await store.list('exercise', exerciseSchema);
  return {
    exercises: new Map<string, Exercise>(exercises.map((e) => [e.id, e.data])),
    newId: randomUUID,
    unit,
  };
}

async function blockFor(store: RecordStore, id: string, athleteId: string): Promise<Block> {
  const block = await store.get('block', id, blockSchema);
  if (block?.athleteId !== athleteId) throw new EditError(422, 'That block is not in this plan.');
  if (block.status === 'done') throw new EditError(422, 'A finished block can’t be changed.');
  return block;
}

/** A change without its explanation, to tell whether a re-upload kept an applied change. */
const changeKey = (c: ReportChange) => canonical({ ...c, why: '' });

/**
 * Check and save an uploaded report. A weekly upload for the same week replaces the earlier one;
 * a block upload always adds a new review, which archives the older ones of that block.
 */
export async function uploadReport(
  store: RecordStore,
  body: z.infer<typeof uploadBodySchema>,
  now: Date,
): Promise<{ id: string; unverified: string[] }> {
  const { report: content, facts } = body.upload;
  const athlete = await athleteOr404(store, body.athleteId);
  if (facts.athlete.id !== body.athleteId) {
    throw new EditError(422, 'These facts are for another athlete.');
  }
  const ctx = await changeContext(store, athlete.unit);
  const problems = [
    ...reportProblems(content, facts),
    ...unknownExercises(content, [...ctx.exercises.values()]).map(
      (name) => `“${name}” isn’t in the exercise library.`,
    ),
  ];

  // The weekly report this one replaces (the same week). A block review never replaces one.
  const extras = factsExtrasSchema.parse(facts);
  const blockId = content.kind === 'block' ? extras.block?.id : undefined;
  const mine = await reportsOf(store, body.athleteId);
  const existing =
    content.kind === 'weekly'
      ? mine.find(
          (r) =>
            r.data.content.kind === 'weekly' &&
            r.data.period.from === facts.period.from &&
            r.data.period.to === facts.period.to,
        )
      : undefined;
  const old = existing?.data;
  // Newer than every other review of this block, so "which one is archived" never ties.
  const newestOfBlock = Math.max(
    0,
    ...mine
      .filter((r) => blockId !== undefined && r.data.blockId === blockId)
      .map((r) => Date.parse(r.data.createdAt)),
  );
  const createdAt = new Date(Math.max(now.getTime(), newestOfBlock + 1)).toISOString();
  // The block review this one archives: the newest of the same block.
  const prior =
    blockId === undefined
      ? undefined
      : mine
          .filter((r) => r.data.content.kind === 'block' && r.data.blockId === blockId)
          .sort((a, b) => b.data.createdAt.localeCompare(a.data.createdAt))[0]?.data;
  // Applied changes come from the weekly report being replaced or the block review being archived.
  const source = old ?? prior;

  // An applied change that comes back must come back unchanged: the plan already holds it, so it
  // keeps its view (and Undo) and skips the live checks (an applied remove's prescription is gone,
  // by design). A new block review may leave one out: it stays in the plan as Apply left it.
  const changeViews: ReportRecord['changeViews'] = {};
  const kept = new Set<string>();
  for (const changeId of Object.keys(source?.applied ?? {})) {
    const was = source?.content.changes.find((c) => c.id === changeId);
    const now = content.changes.find((c) => c.id === changeId);
    if (!old && !now) continue;
    if (!was || !now || changeKey(was) !== changeKey(now)) {
      throw new EditError(
        422,
        `Change ${changeId} was applied from the earlier version. Undo it first, or keep it unchanged in the update.`,
      );
    }
    const view = source?.changeViews[changeId];
    if (view) changeViews[changeId] = view;
    kept.add(changeId);
  }

  for (const change of content.changes) {
    if (problems.length > 0) break;
    if (kept.has(change.id)) continue;
    const block = await blockFor(store, change.blockId, body.athleteId);
    const target = changeTarget(block, change);
    if (
      content.kind === 'weekly' &&
      (target === 'settings' || (target && target.week !== facts.nextWeek?.week))
    ) {
      problems.push(`Change ${change.id} isn’t in next week.`);
      continue;
    }
    const view = describeChange(block, change, ctx);
    if (!view) problems.push(`Change ${change.id} doesn’t fit the plan as it is now.`);
    else changeViews[change.id] = view;
  }
  if (problems.length > 0) {
    throw new EditError(422, `The report can’t be saved: ${problems.slice(0, 5).join(' ')}`);
  }

  const stepIds = new Set(content.steps.map((s) => s.id));
  const asked = Object.fromEntries(
    content.askAbout.flatMap((a) => {
      const quote = facts.log.find((l) => l.setId === a.setId)?.quote;
      return quote === undefined ? [] : [[a.setId, quote]];
    }),
  );
  const keep = <V>(rec: Record<string, V> | undefined, ok: (k: string) => boolean) =>
    Object.fromEntries(Object.entries(rec ?? {}).filter(([k]) => ok(k)));

  const record: ReportRecord = reportRecordSchema.parse({
    athleteId: body.athleteId,
    content,
    period: facts.period,
    ...(blockId ? { blockId } : {}),
    unverified: unverifiedNumbers(content, facts),
    decisions: keep(old?.decisions, (k) => stepIds.has(k)),
    reasons: keep(old?.reasons, (k) => stepIds.has(k)),
    asked,
    answers: keep(old?.answers, (k) => k in asked),
    changeViews,
    applied: keep(source?.applied, (k) => kept.has(k)),
    createdAt,
  });
  const id = existing?.id ?? randomUUID();
  await store.put('report', { id, data: record });
  return { id, unverified: record.unverified };
}

// ---------------------------------------------------------------- Review's writes

export const reviewBodySchema = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('decide'),
    reportId: recordIdSchema,
    stepId: z.string().max(40),
    decision: z.enum(['done', 'notnow']).nullable(),
    reason: textSchema(300).optional(),
  }),
  z.strictObject({
    op: z.literal('answer'),
    reportId: recordIdSchema,
    setId: setIdSchema,
    /** Empty clears the answer. */
    answer: textSchema(500),
  }),
  z.strictObject({
    op: z.literal('apply'),
    reportId: recordIdSchema,
    changeId: z.string().max(40),
  }),
  z.strictObject({ op: z.literal('undo'), reportId: recordIdSchema, changeId: z.string().max(40) }),
]);
export type ReviewBody = z.infer<typeof reviewBodySchema>;

/** A copy of a record without one key. */
const omit = <V>(rec: Record<string, V>, key: string): Record<string, V> =>
  Object.fromEntries(Object.entries(rec).filter(([k]) => k !== key));

/** Is a session logged against this planned day? */
async function dayIsLogged(
  store: RecordStore,
  blockId: string,
  block: Block,
  target: { week: number; day: number },
  today: string,
): Promise<boolean> {
  const months: string[] = [];
  const last = monthOf(blockEnd(block) > today ? blockEnd(block) : today);
  for (let m = monthOf(block.startDate); m <= last; m = addMonths(m, 1)) months.push(m);
  const sessions = await store.list('session', sessionSchema, { months });
  return sessions.some(
    (s) =>
      s.data.planned?.blockId === blockId &&
      s.data.planned.week === target.week &&
      s.data.planned.day === target.day,
  );
}

export async function reviewReport(store: RecordStore, body: ReviewBody, now: Date): Promise<void> {
  const report = await store.get('report', body.reportId, reportRecordSchema);
  if (!report) throw new EditError(404, 'That report no longer exists.');
  if (replacedBy({ data: report }, await reportsOf(store, report.athleteId))) {
    throw new EditError(
      409,
      'This review is archived: a newer review of this block replaced it. Use the newest one.',
    );
  }
  let next: ReportRecord = report;

  if (body.op === 'decide') {
    if (!report.content.steps.some((s) => s.id === body.stepId)) {
      throw new EditError(404, 'That step is not in the report.');
    }
    const decisions = omit(report.decisions, body.stepId);
    const reasons = omit(report.reasons, body.stepId);
    if (body.decision !== null) decisions[body.stepId] = body.decision;
    if (body.decision === 'notnow' && body.reason) reasons[body.stepId] = body.reason;
    next = { ...report, decisions, reasons };
  }

  if (body.op === 'answer') {
    if (!(body.setId in report.asked))
      throw new EditError(404, 'The report didn’t ask about that set.');
    const answers = omit(report.answers, body.setId);
    if (body.answer !== '') answers[body.setId] = body.answer;
    next = { ...report, answers };
  }

  if (body.op === 'apply' || body.op === 'undo') {
    const change = report.content.changes.find((c) => c.id === body.changeId);
    if (!change) throw new EditError(404, 'That change is not in the report.');
    const athlete = await athleteOr404(store, report.athleteId);
    const block = await blockFor(store, change.blockId, report.athleteId);
    const applied = report.applied[change.id];
    if (body.op === 'apply' && applied) throw new EditError(422, 'That change is already applied.');
    if (body.op === 'undo' && !applied) throw new EditError(422, 'That change isn’t applied.');
    const target =
      body.op === 'undo' && applied
        ? applied.after.kind === 'day'
          ? { week: applied.after.week, day: applied.after.day }
          : 'settings'
        : changeTarget(block, change);
    if (target === null) throw new EditError(422, 'That prescription is no longer in the plan.');
    if (
      target !== 'settings' &&
      (await dayIsLogged(store, change.blockId, block, target, todayIn(now)))
    ) {
      throw new EditError(422, 'That day already has a logged session, so it can’t be changed.');
    }
    if (body.op === 'apply') {
      const result = applyChange(block, change, await changeContext(store, athlete.unit));
      if (!result.ok) throw new EditError(422, result.error);
      await store.put('block', { id: change.blockId, data: result.block });
      next = {
        ...report,
        applied: {
          ...report.applied,
          [change.id]: { at: now.toISOString(), before: result.before, after: result.after },
        },
      };
    } else if (applied) {
      const result = undoChange(block, applied);
      if (!result.ok) throw new EditError(422, result.error);
      await store.put('block', { id: change.blockId, data: result.block });
      next = { ...report, applied: omit(report.applied, change.id) };
    }
  }

  await store.put('report', { id: body.reportId, data: reportRecordSchema.parse(next) });
}
