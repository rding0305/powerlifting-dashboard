/**
 * Review reports (spec parts 4 and 5): the weekly report and the block report, written in a coding
 * chat (no API cost) from a facts bundle the server computes, then uploaded. The upload is checked
 * here: the report's shape, its set questions and suggested changes against the facts, and every
 * number in its text against the facts (allowing for rounding). A number that isn't there is
 * listed on the report as unverified instead of being silently trusted. Same approach as the
 * household finance app.
 */
import { z } from 'zod';
import { isoDateSchema, recordIdSchema, textSchema } from './commonSchemas.js';
import { nameKey } from './exerciseNames.js';
import {
  BLOCK_TYPES,
  plannedDaySchema,
  plannedLoadSchema,
  repsSchema,
  setTagSchema,
} from './schemas.js';

export const REPORT_KINDS = { weekly: 'Weekly report', block: 'Block report' } as const;
export type ReportKind = keyof typeof REPORT_KINDS;
export const reportKindSchema = z.enum(['weekly', 'block']);

const text = (max: number) => textSchema(max).pipe(z.string().min(1));

/** A logged set's id in the facts' `log`: session id, entry index, set index. */
export const setIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}\.\d{1,2}\.\d{1,2}$/);
export const setId = (sessionId: string, entry: number, set: number) =>
  `${sessionId}.${String(entry)}.${String(set)}`;

const changeIdSchema = z.string().regex(/^[a-z0-9-]{1,40}$/);

const rpeRange = z
  .strictObject({ min: z.number().min(0).max(10), max: z.number().min(0).max(10) })
  .refine((r) => Number.isInteger(r.min * 2) && Number.isInteger(r.max * 2), 'RPE goes in halves')
  .refine((r) => r.min <= r.max, 'min at most max');

const changeBase = { id: changeIdSchema, why: text(600), blockId: recordIdSchema };

/**
 * A suggested change to next week's planned days (weekly) or the next block's draft (block).
 * Exercises are named, not given by id; the upload refuses names the library doesn't know.
 */
export const reportChangeSchema = z.discriminatedUnion('op', [
  /** Change some fields of one prescription; absent fields stay as they are. */
  z.strictObject({
    op: z.literal('edit'),
    ...changeBase,
    prescriptionId: recordIdSchema,
    sets: z.number().int().min(1).max(30).optional(),
    reps: repsSchema.optional(),
    load: plannedLoadSchema.optional(),
    /** null clears the target RPE. */
    rpe: rpeRange.nullable().optional(),
    note: textSchema(300).nullable().optional(),
  }),
  /** Same sets, reps, load and RPE on another exercise. */
  z.strictObject({
    op: z.literal('swap'),
    ...changeBase,
    prescriptionId: recordIdSchema,
    exercise: text(60),
  }),
  /** A new prescription on a planned day (a top or overwarm single is one of these). */
  z.strictObject({
    op: z.literal('add'),
    ...changeBase,
    week: z.number().int().min(1).max(20),
    day: z.number().int().min(1).max(7),
    exercise: text(60),
    sets: z.number().int().min(1).max(30),
    reps: repsSchema,
    load: plannedLoadSchema,
    rpe: rpeRange.optional(),
    tag: setTagSchema.default('working'),
    note: textSchema(300).optional(),
    /** Goes after this prescription on the day; absent: at the end. */
    after: recordIdSchema.optional(),
  }),
  z.strictObject({
    op: z.literal('remove'),
    ...changeBase,
    prescriptionId: recordIdSchema,
  }),
  /** Block settings (block report only). */
  z.strictObject({
    op: z.literal('settings'),
    ...changeBase,
    name: text(60).optional(),
    type: z.enum(BLOCK_TYPES).optional(),
    weeks: z.number().int().min(1).max(20).optional(),
    daysPerWeek: z.number().int().min(1).max(7).optional(),
    goal: textSchema(300).nullable().optional(),
  }),
]);
export type ReportChange = z.infer<typeof reportChangeSchema>;

const unique = <T>(key: (x: T) => string, what: string) =>
  [(list: T[]) => new Set(list.map(key)).size === list.length, `${what} must be unique.`] as const;

export const reportContentSchema = z
  .object({
    kind: reportKindSchema,
    title: text(120),
    /** The report in one sentence. */
    headline: text(300),
    /** 3–5 sentences: what happened, what changed, why. */
    summary: text(1500),
    sections: z
      .array(
        z.object({
          heading: text(120),
          /** good: on track; watch: keep an eye on it; act: worth doing something about soon. */
          status: z.enum(['good', 'watch', 'act']),
          paragraphs: z.array(text(1500)).min(1).max(6),
        }),
      )
      .max(10),
    /** What to do: 1–4 for a week, up to 8 for a block, most important first. */
    steps: z
      .array(
        z.object({
          id: z.string().regex(/^[a-z0-9-]{1,40}$/),
          text: text(400),
          why: text(800).optional(),
        }),
      )
      .max(8)
      .refine(...unique((s: { id: string }) => s.id, 'Step ids')),
    /** Block report: what moved, and what didn't. */
    progressed: z.array(text(400)).max(8).default([]),
    stalled: z.array(text(400)).max(8).default([]),
    /** Possible explanations for a pattern, each tested against the data. */
    explanations: z
      .array(
        z.object({
          title: text(200),
          likelihood: z.enum(['supported', 'plausible', 'speculative', 'unlikely']),
          evidence: text(1200),
          against: text(1000),
          check: text(500),
        }),
      )
      .max(6)
      .default([]),
    /** Things for the athlete and coach to decide or answer (pain: see a professional). */
    questions: z.array(text(400)).max(8).default([]),
    /** Follow-through on the last report's steps. */
    sinceLast: z
      .array(
        z.object({ item: text(300), status: z.enum(['done', 'open', 'unknown']), note: text(500) }),
      )
      .max(12)
      .default([]),
    /** What couldn't be judged for lack of data, and what would fill the gap. */
    gaps: z.array(text(300)).max(8).default([]),
    /** Single sets from the facts' `log` the data can't explain. */
    askAbout: z
      .array(z.object({ setId: setIdSchema, question: text(400) }))
      .max(12)
      .refine(...unique((a: { setId: string }) => a.setId, 'Set questions')),
    changes: z
      .array(reportChangeSchema)
      .max(16)
      .refine(...unique((c: { id: string }) => c.id, 'Change ids'))
      .default([]),
  })
  .refine((c) => c.kind === 'block' || c.steps.length <= 4, {
    message: 'A weekly report has at most 4 steps.',
    path: ['steps'],
  })
  .refine((c) => c.kind === 'block' || c.changes.every((ch) => ch.op !== 'settings'), {
    message: 'Only a block report changes block settings.',
    path: ['changes'],
  });
export type ReportContent = z.infer<typeof reportContentSchema>;

/** What the facts must carry for the upload checks; the rest is free-form. */
const factsCoreSchema = z
  .object({
    kind: reportKindSchema,
    athlete: z.object({ id: recordIdSchema }).loose(),
    period: z.object({ from: isoDateSchema, to: isoDateSchema }),
    generatedAt: z.iso.datetime(),
    today: isoDateSchema,
    log: z.array(z.object({ setId: setIdSchema, quote: z.string().max(200) }).loose()),
    /** Weekly: where changes may go. */
    nextWeek: z
      .object({ blockId: recordIdSchema, week: z.number().int() })
      .loose()
      .nullable()
      .optional(),
    /** Block: the draft that changes go to. */
    nextBlock: z.object({ id: recordIdSchema }).loose().nullable().optional(),
  })
  .loose();
export type FactsCore = z.infer<typeof factsCoreSchema>;

/** What gets uploaded: the report and the facts bundle it was written from, unchanged. */
export const reportUploadSchema = z.object({ report: reportContentSchema, facts: factsCoreSchema });
export type ReportUpload = z.infer<typeof reportUploadSchema>;

/** A planned day as it was before or after an applied change; null: the day didn't exist. */
const daySnapshot = z.object({
  kind: z.literal('day'),
  week: z.number().int(),
  day: z.number().int(),
  value: plannedDaySchema.nullable(),
});
const settingsSnapshot = z.object({
  kind: z.literal('settings'),
  value: z.object({
    name: z.string(),
    type: z.enum(BLOCK_TYPES),
    weeks: z.number().int(),
    daysPerWeek: z.number().int(),
    goal: z.string().optional(),
  }),
});
export const snapshotSchema = z.discriminatedUnion('kind', [daySnapshot, settingsSnapshot]);
export type Snapshot = z.infer<typeof snapshotSchema>;

/** How Review shows a change: where, and what it was and will be. */
export const changeViewSchema = z.object({
  where: z.string().max(200),
  before: z.string().max(400),
  after: z.string().max(400),
});
export type ChangeView = z.infer<typeof changeViewSchema>;

export const reportRecordSchema = z.object({
  athleteId: recordIdSchema,
  content: reportContentSchema,
  period: z.object({ from: isoDateSchema, to: isoDateSchema }),
  /** The block a block report covers. */
  blockId: recordIdSchema.optional(),
  /** Numbers in the text that aren't in the facts. */
  unverified: z.array(z.string()).max(50),
  /** stepId → what was decided. */
  decisions: z.record(z.string(), z.enum(['done', 'notnow'])).default({}),
  /** stepId → why not, for a step marked "Not now". The next report reads it. */
  reasons: z.record(z.string(), text(300)).default({}),
  /** setId → the set as Review quotes it (from the facts' log at upload). */
  asked: z.record(setIdSchema, z.string().max(200)).default({}),
  /** setId → the athlete's answer. The next report reads it. */
  answers: z.record(setIdSchema, text(500)).default({}),
  /** changeId → how Review shows it, worked out from the plan at upload. */
  changeViews: z.record(changeIdSchema, changeViewSchema).default({}),
  /** changeId → what Apply changed, for Undo and for the next report. */
  applied: z
    .record(
      changeIdSchema,
      z.object({ at: z.iso.datetime(), before: snapshotSchema, after: snapshotSchema }),
    )
    .default({}),
  createdAt: z.iso.datetime(),
});
export type ReportRecord = z.infer<typeof reportRecordSchema>;

interface Dated {
  data: Pick<ReportRecord, 'content' | 'blockId' | 'createdAt'>;
}

/**
 * The block review that archived this one: the next newer block report of the same block. An
 * archived review stays on Review, read-only, and the newest one's facts carry its decisions and
 * answers. Weekly reports are updated in place instead, so they're never archived.
 */
export function replacedBy<T extends Dated>(report: Dated, all: readonly T[]): T | undefined {
  const d = report.data;
  if (d.content.kind !== 'block' || d.blockId === undefined) return undefined;
  return all
    .filter(
      (r) =>
        r.data.content.kind === 'block' &&
        r.data.blockId === d.blockId &&
        r.data.createdAt > d.createdAt,
    )
    .sort((a, b) => a.data.createdAt.localeCompare(b.data.createdAt))[0];
}

// ---------------------------------------------------------------- upload checks

/**
 * What the facts make wrong about the report: set questions not in the log, and changes outside
 * next week (weekly) or the next block's draft (block). Each problem refuses the upload.
 */
export function reportProblems(content: ReportContent, facts: FactsCore): string[] {
  const problems: string[] = [];
  if (content.kind !== facts.kind) {
    problems.push(`This is a ${content.kind} report, but the facts are for a ${facts.kind} one.`);
  }
  const sets = new Set(facts.log.map((l) => l.setId));
  for (const a of content.askAbout) {
    if (!sets.has(a.setId)) problems.push(`Set ${a.setId} isn’t in the facts’ log.`);
  }
  if (content.changes.length > 0) {
    const target = facts.kind === 'weekly' ? facts.nextWeek?.blockId : facts.nextBlock?.id;
    if (!target) {
      problems.push(
        facts.kind === 'weekly'
          ? 'The facts have no next week planned, so there is nothing to change.'
          : 'The facts have no next block drafted, so there is nothing to change.',
      );
    } else {
      for (const c of content.changes) {
        if (c.blockId !== target) problems.push(`Change ${c.id} points at another block.`);
        if (c.op === 'add' && facts.kind === 'weekly' && c.week !== facts.nextWeek?.week) {
          problems.push(`Change ${c.id} adds to a week other than next week.`);
        }
      }
    }
  }
  return problems;
}

/** Exercise names in the changes that the library (names and aliases) doesn't know. */
export function unknownExercises(
  content: ReportContent,
  library: readonly { name: string; aliases: readonly string[] }[],
): string[] {
  const known = new Set(library.flatMap((e) => [e.name, ...e.aliases].map(nameKey)));
  return [
    ...new Set(
      content.changes.flatMap((c) =>
        (c.op === 'add' || c.op === 'swap') && !known.has(nameKey(c.exercise)) ? [c.exercise] : [],
      ),
    ),
  ];
}

// ---------------------------------------------------------------- number check

const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
/** Opaque ids: their digits are not facts. */
const isIdKey = (key: string) => /(^id$|Id$|Ids$|^setId)/.test(key);
const toNumber = (s: string) => Number(s.replace(/,/g, ''));

/** Every number in the facts, as values and inside strings, with rounded forms. */
export function factNumbers(facts: unknown): Set<number> {
  const out = new Set<number>();
  const add = (n: number) => {
    out.add(n);
    out.add(Math.round(n));
    out.add(Math.round(n * 10) / 10);
    out.add(Math.round(n * 100) / 100);
  };
  const walk = (v: unknown, key: string) => {
    if (typeof v === 'number' && Number.isFinite(v)) {
      add(Math.abs(v));
    } else if (typeof v === 'string') {
      for (const m of v.match(NUMBER) ?? []) add(toNumber(m));
    } else if (Array.isArray(v)) {
      for (const x of v) walk(x, key);
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) if (!isIdKey(k)) walk(x, k);
    }
  };
  walk(facts, '');
  return out;
}

/** The numbers a report's own changes make true: the new sets, reps, loads and RPEs. */
function changeNumbers(content: ReportContent): number[] {
  return content.changes.flatMap((c) => {
    const nums: number[] = [];
    if ('sets' in c && c.sets !== undefined) nums.push(c.sets);
    if ('reps' in c && c.reps) {
      if (c.reps.kind === 'fixed') nums.push(c.reps.n);
      if (c.reps.kind === 'range') nums.push(c.reps.min, c.reps.max);
      if (c.reps.kind === 'perSet') nums.push(...c.reps.each);
    }
    if ('load' in c && c.load) {
      if (c.load.kind === 'weight') nums.push(c.load.weight.value);
      if (c.load.kind === 'percent' || c.load.kind === 'ofSingle') nums.push(c.load.percent);
      if (c.load.kind === 'perSet') nums.push(...c.load.each);
    }
    if ('rpe' in c && c.rpe) nums.push(c.rpe.min, c.rpe.max);
    if (c.op === 'settings') nums.push(c.weeks ?? 0, c.daysPerWeek ?? 0);
    return nums;
  });
}

/** All the prose in a report, for the number check. */
export function reportTexts(c: ReportContent): string[] {
  return [
    c.title,
    c.headline,
    c.summary,
    ...c.sections.flatMap((s) => [s.heading, ...s.paragraphs]),
    ...c.steps.flatMap((s) => [s.text, s.why ?? '']),
    ...c.progressed,
    ...c.stalled,
    ...c.explanations.flatMap((e) => [e.title, e.evidence, e.against, e.check]),
    ...c.questions,
    ...c.sinceLast.flatMap((s) => [s.item, s.note]),
    ...c.gaps,
    ...c.askAbout.map((a) => a.question),
    ...c.changes.map((ch) => ch.why),
  ];
}

/**
 * Numbers in the report that aren't in the facts. Small whole numbers (0–12) pass: counts,
 * weeks, days and ordinals in ordinary prose. So do the values the report's changes set.
 */
export function unverifiedNumbers(content: ReportContent, facts: unknown): string[] {
  const known = factNumbers(facts);
  for (const n of changeNumbers(content)) known.add(n);
  const bad = new Set<string>();
  for (const t of reportTexts(content)) {
    for (const m of t.match(NUMBER) ?? []) {
      const n = toNumber(m);
      if ((Number.isInteger(n) && n <= 12) || known.has(n) || known.has(Math.round(n))) continue;
      bad.add(m);
    }
  }
  return [...bad].slice(0, 50);
}
