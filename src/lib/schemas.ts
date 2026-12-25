/**
 * The stored records (spec part 2), one schema per record kind. Every write is parsed with these,
 * and every read is validated again after decryption.
 */
import { z } from 'zod';
import {
  isoDateSchema,
  nameSchema,
  recordIdSchema,
  textSchema,
  unitSchema,
  weightSchema,
} from './commonSchemas.js';

// ---------------------------------------------------------------- athletes

/** Which rep of a set the athlete times by frame-stepping (one concentric time per set). */
export const TIMED_REPS = ['last', 'first', 'slowest'] as const;

export const athleteSchema = z.strictObject({
  name: nameSchema,
  /** Unit for entry and display. Each stored weight keeps its own unit. */
  unit: unitSchema,
  weightClass: textSchema(20).optional(),
  note: textSchema(500).optional(),
  timedRep: z.enum(TIMED_REPS).default('last'),
  /** Hidden from the switcher without losing history. */
  archived: z.boolean().default(false),
  /** Position in the name tabs (lowest first); unset sorts after, by name. */
  order: z.number().int().min(0).max(100).optional(),
  /** Morning workout reminders on planned days (spec part 7). Unset is off. */
  reminders: z.boolean().optional(),
});
export type Athlete = z.infer<typeof athleteSchema>;

// ---------------------------------------------------------------- push reminders

/**
 * The browsers' own push services. The server POSTs to a phone's endpoint every morning, so only
 * these hosts are accepted: an arbitrary address would let anyone signed in aim the server at it.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^web\.push\.apple\.com$/,
  /^[a-z0-9.-]+\.push\.apple\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9.-]+\.notify\.windows\.com$/,
];
export function isPushServiceUrl(value: string): boolean {
  const url = new URL(value);
  return (
    url.protocol === 'https:' && url.port === '' && PUSH_HOSTS.some((h) => h.test(url.hostname))
  );
}

/** A browser push subscription as `PushSubscription.toJSON()` gives it (base64url keys). */
export const pushSubscriptionSchema = z.strictObject({
  endpoint: z.url().max(1000).refine(isPushServiceUrl, 'Not a browser push service'),
  keys: z.strictObject({
    p256dh: z.string().regex(/^[A-Za-z0-9_=-]{40,200}$/),
    auth: z.string().regex(/^[A-Za-z0-9_=-]{8,100}$/),
  }),
});
export type PushSubscriptionData = z.infer<typeof pushSubscriptionSchema>;

/** One phone that gets one person's reminders (stored record kind `push`). */
export const pushRecordSchema = z.strictObject({
  athleteId: recordIdSchema,
  subscription: pushSubscriptionSchema,
  createdAt: z.iso.datetime(),
});
export type PushRecord = z.infer<typeof pushRecordSchema>;

/** Athletes in name-tab order. */
export function sortAthletes<T extends { data: Athlete }>(list: readonly T[]): T[] {
  return [...list].sort(
    (a, b) =>
      (a.data.order ?? 1000) - (b.data.order ?? 1000) || a.data.name.localeCompare(b.data.name),
  );
}

// ---------------------------------------------------------------- exercises

export const LIFTS = ['squat', 'bench', 'deadlift'] as const;
export const liftSchema = z.enum(LIFTS);
export type Lift = z.infer<typeof liftSchema>;

export const MUSCLES = [
  'quads',
  'glutes',
  'hamstrings',
  'adductors',
  'abductors',
  'calves',
  'chest',
  'front-delts',
  'side-delts',
  'rear-delts',
  'triceps',
  'biceps',
  'forearms',
  'lats',
  'upper-back',
  'lower-back',
  'abs',
] as const;
export const muscleSchema = z.enum(MUSCLES);
export type Muscle = z.infer<typeof muscleSchema>;

export const LOAD_TYPES = ['barbell', 'dumbbell', 'machine', 'bodyweight'] as const;

export const exerciseSchema = z
  .strictObject({
    name: nameSchema,
    /** Other names that mean this exercise ("LB Squat"), for typing and the import. */
    aliases: z.array(nameSchema).max(20).default([]),
    /** competition: the lift itself; variation: counts toward `lift`; accessory: neither. */
    role: z.enum(['competition', 'variation', 'accessory']),
    lift: liftSchema.optional(),
    /** Counted as a full set each. */
    primary: z.array(muscleSchema).max(6).default([]),
    /** Counted as half a set each. */
    secondary: z.array(muscleSchema).max(8).default([]),
    /** dumbbell: entered per hand. bodyweight: the load is the added weight. */
    loadType: z.enum(LOAD_TYPES),
    defaultUnit: unitSchema,
  })
  .refine((e) => (e.role === 'accessory') === (e.lift === undefined), {
    message: 'Competition lifts and variations name their lift; accessories do not',
    path: ['lift'],
  });
export type Exercise = z.infer<typeof exerciseSchema>;

// ---------------------------------------------------------------- blocks and prescriptions

export const BLOCK_TYPES = [
  'hypertrophy',
  'strength',
  'peaking',
  'deload',
  'pivot',
  'max-test',
] as const;

/** RPE 0–10 in halves. 0 is real here: the coach trains at "RPE 0", about 10 reps in reserve. */
const rpeValue = z
  .number()
  .min(0)
  .max(10)
  .refine((n) => Number.isInteger(n * 2), 'RPE goes in halves');

export const repsSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('fixed'), n: z.number().int().min(1).max(100) }),
  z
    .strictObject({
      kind: z.literal('range'),
      min: z.number().int().min(1).max(100),
      max: z.number().int().min(1).max(100),
    })
    .refine((r) => r.min < r.max, 'min below max'),
  z.strictObject({ kind: z.literal('amrap') }),
  /** Reps for each set in order, e.g. 9 then 8 (coach, 2026-11-28); one entry per set. */
  z.strictObject({
    kind: z.literal('perSet'),
    each: z.array(z.number().int().min(1).max(100)).min(1).max(30),
  }),
]);
export type Reps = z.infer<typeof repsSchema>;

export const plannedLoadSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('weight'), weight: weightSchema }),
  /** A share of the athlete's current e1RM for the exercise's lift. */
  z.strictObject({ kind: z.literal('percent'), percent: z.number().min(1).max(120) }),
  /** Blank: work up, or bodyweight. */
  z.strictObject({ kind: z.literal('open') }),
  /** A weight for each set in order, e.g. a work-up 410, 430, 450 (coach, 2026-12-05). */
  z.strictObject({
    kind: z.literal('perSet'),
    unit: unitSchema,
    each: z.array(z.number().min(0).max(2000)).min(1).max(30),
  }),
  /**
   * Steps on a machine's stack from the heaviest working set of the athlete's last session on
   * the exercise: 1 is one step up, 0 the same weight, -1 one down (coach, 2026-12-10).
   */
  z.strictObject({ kind: z.literal('step'), steps: z.number().int().min(-5).max(5) }),
  /**
   * Back-offs at a share of the single of the same exercise made earlier in the session, or, on a
   * day planned without one, in the 7 days before; rounded to 2.5 or 5 in that single's unit
   * (coach, 2026-12-24).
   */
  z.strictObject({
    kind: z.literal('ofSingle'),
    percent: z.number().min(40).max(100),
    roundTo: z.union([z.literal(2.5), z.literal(5)]),
  }),
]);
export type PlannedLoad = z.infer<typeof plannedLoadSchema>;

export const SET_TAGS = [
  'warm-up',
  'last-warm-up',
  'working',
  'top',
  'overwarm',
  'back-off',
  'attempt',
] as const;
export const setTagSchema = z.enum(SET_TAGS);
export type SetTag = z.infer<typeof setTagSchema>;

export const prescriptionSchema = z
  .strictObject({
    /** Stable id, so a logged entry and a report's suggested change can point at it. */
    id: recordIdSchema,
    exerciseId: recordIdSchema,
    sets: z.number().int().min(1).max(30),
    reps: repsSchema,
    load: plannedLoadSchema,
    rpe: z
      .strictObject({ min: rpeValue, max: rpeValue })
      .refine((r) => r.min <= r.max, 'min at most max')
      .optional(),
    tag: setTagSchema.default('working'),
    note: textSchema(300).optional(),
  })
  .refine((p) => p.reps.kind !== 'perSet' || p.reps.each.length === p.sets, {
    message: 'Reps per set need one number for each set',
    path: ['reps'],
  })
  .refine((p) => p.load.kind !== 'perSet' || p.load.each.length === p.sets, {
    message: 'Weights per set need one weight for each set',
    path: ['load'],
  });
export type Prescription = z.infer<typeof prescriptionSchema>;

/** Why a planned day was skipped (coach, 2026-11-27). */
export const SKIP_REASONS = ['sick', 'pain', 'travel', 'schedule', 'other'] as const;
export const skipSchema = z.strictObject({
  reason: z.enum(SKIP_REASONS),
  note: textSchema(300).optional(),
});
export type Skip = z.infer<typeof skipSchema>;
export type SkipReason = Skip['reason'];

export const plannedDaySchema = z.strictObject({
  week: z.number().int().min(1).max(20),
  day: z.number().int().min(1).max(7),
  date: isoDateSchema.optional(),
  items: z.array(prescriptionSchema).max(30),
  /** Marked skipped on purpose. A session logged against the day still counts as done. */
  skipped: skipSchema.optional(),
});
export type PlannedDay = z.infer<typeof plannedDaySchema>;

export const blockSchema = z
  .strictObject({
    athleteId: recordIdSchema,
    name: nameSchema,
    type: z.enum(BLOCK_TYPES),
    startDate: isoDateSchema,
    weeks: z.number().int().min(1).max(20),
    daysPerWeek: z.number().int().min(1).max(7),
    goal: textSchema(300).optional(),
    meetId: recordIdSchema.optional(),
    /** draft: being written (reports' changes apply here); active and done: running or past. */
    status: z.enum(['draft', 'active', 'done']),
    days: z.array(plannedDaySchema).max(140),
  })
  .refine((b) => b.days.every((d) => d.week <= b.weeks && d.day <= b.daysPerWeek), {
    message: 'A planned day falls outside the block',
    path: ['days'],
  })
  .refine(
    (b) => new Set(b.days.map((d) => `${String(d.week)}-${String(d.day)}`)).size === b.days.length,
    { message: 'Two planned days share a week and day', path: ['days'] },
  );
export type Block = z.infer<typeof blockSchema>;

// ---------------------------------------------------------------- logged sessions

const httpsUrl = z
  .url()
  .max(500)
  .refine((u) => new URL(u).protocol === 'https:', 'Links must be https');

export const loggedSetSchema = z.strictObject({
  /** Null for a bodyweight-only set (pull-ups with no added load). */
  load: weightSchema.nullable(),
  /** Reps completed. A missed set keeps the reps done before the failed one (0 for a single). */
  reps: z.number().int().min(0).max(100),
  rpe: rpeValue.optional(),
  /** Concentric seconds for the timed rep, frame-stepped by hand. */
  repTime: z.number().min(0.05).max(30).optional(),
  tag: setTagSchema,
  made: z.boolean(),
  video: httpsUrl.optional(),
});
export type LoggedSet = z.infer<typeof loggedSetSchema>;

/** How a lift felt: off, okay or grooved. One tap in Log, so feel can be compared between blocks. */
export const GROOVES = ['off', 'okay', 'grooved'] as const;
export type Groove = (typeof GROOVES)[number];

export const sessionEntrySchema = z
  .strictObject({
    exerciseId: recordIdSchema,
    /** The prescription this entry was logged against, if any. */
    prescriptionId: recordIdSchema.optional(),
    /**
     * The prescription this entry was done instead of (a swap: one-arm pushdowns for the planned
     * tricep extension). Never set with `prescriptionId`: a swap's sets aren't the plan's sets.
     */
    replaces: recordIdSchema.optional(),
    sets: z.array(loggedSetSchema).max(40),
    note: textSchema(300).optional(),
    /** How grooved the lift felt that day (main lifts and their variations; coach, 2026-12-13). */
    groove: z.enum(GROOVES).optional(),
  })
  .refine((e) => e.prescriptionId === undefined || e.replaces === undefined, {
    message: 'An entry follows its plan line or replaces it, not both',
    path: ['replaces'],
  });
export type SessionEntry = z.infer<typeof sessionEntrySchema>;

/** Knee sleeves on squat: stiff ones change what a squat max means, so it's kept per session. */
export const SLEEVES = ['stiff', 'regular', 'none'] as const;
export const gearSchema = z.strictObject({
  sleeves: z.enum(SLEEVES).optional(),
  belt: z.boolean().optional(),
});
export type Gear = z.infer<typeof gearSchema>;

export const sessionSchema = z.strictObject({
  athleteId: recordIdSchema,
  date: isoDateSchema,
  /** The planned day this session followed; absent for an unplanned session. */
  planned: z
    .strictObject({
      blockId: recordIdSchema,
      week: z.number().int().min(1).max(20),
      day: z.number().int().min(1).max(7),
    })
    .optional(),
  type: z.enum(['normal', 'max-test', 'meet']),
  bodyweight: weightSchema.optional(),
  notes: textSchema(1000).optional(),
  pain: z.strictObject({ where: textSchema(80), what: textSchema(500) }).optional(),
  cardioMinutes: z.number().int().min(0).max(600).optional(),
  /** What was worn (absent: not noted). */
  gear: gearSchema.optional(),
  entries: z.array(sessionEntrySchema).max(30),
  /**
   * Plan lines taken off this session on purpose (Remove exercise), so reopening it doesn't put
   * them back (coach, 2026-12-07).
   */
  removed: z.array(recordIdSchema).max(30).optional(),
  /** When the session was first saved: points count only if within 3 days of `date`. */
  createdAt: z.iso.datetime(),
});
export type Session = z.infer<typeof sessionSchema>;

// ---------------------------------------------------------------- meets and notes

export const meetSchema = z.strictObject({
  athleteId: recordIdSchema,
  date: isoDateSchema,
  name: nameSchema,
  federation: textSchema(40).optional(),
  bodyweight: weightSchema.optional(),
});
export type Meet = z.infer<typeof meetSchema>;

// ---------------------------------------------------------------- daily log and targets

/** Daily-log fields that can earn points; each remembers when it was first entered. */
export const DAY_FIELDS = [
  'bodyweight',
  'calories',
  'protein',
  'carbs',
  'fat',
  'steps',
  'inclineWalk',
  'sleepHours',
] as const;
export type DayField = (typeof DAY_FIELDS)[number];

const grams = z.number().min(0).max(2000);

/** One person's optional daily log for one date (spec part 6). Every field is optional. */
export const dayLogSchema = z.strictObject({
  athleteId: recordIdSchema,
  date: isoDateSchema,
  bodyweight: weightSchema.optional(),
  calories: z.number().int().min(0).max(20000).optional(),
  protein: grams.optional(),
  carbs: grams.optional(),
  fat: grams.optional(),
  steps: z.number().int().min(0).max(200_000).optional(),
  inclineWalk: z
    .strictObject({ done: z.boolean(), minutes: z.number().int().min(0).max(600).optional() })
    .optional(),
  sleepHours: z.number().min(0).max(24).optional(),
  note: textSchema(500).optional(),
  /** When each field first got a value. Editing a value later keeps its first time. */
  firstEntered: z.partialRecord(z.enum(DAY_FIELDS), z.iso.datetime()).default({}),
});
export type DayLog = z.infer<typeof dayLogSchema>;

const range = (max: number) =>
  z
    .strictObject({ min: z.number().min(0).max(max), max: z.number().min(0).max(max) })
    .refine((r) => r.min <= r.max, 'min at most max');

/**
 * One person's targets from `effectiveFrom` on. A newer record replaces it from its own date, so
 * changing a target never rescores past days. An absent target can't score.
 */
export const targetSchema = z.strictObject({
  athleteId: recordIdSchema,
  effectiveFrom: isoDateSchema,
  calories: range(20000).optional(),
  protein: range(2000).optional(),
  carbs: range(2000).optional(),
  fat: range(2000).optional(),
  steps: z.strictObject({ min: z.number().int().min(0).max(200_000) }).optional(),
  /** On: a done incline walk scores that day. */
  inclineWalk: z.boolean().optional(),
  /** Incline walk minutes to reach each week (Monday to Sunday). Tracked on Today; never scored. */
  inclineWalkWeekMinutes: z.number().int().min(1).max(5000).optional(),
  sleepHours: range(24).optional(),
});
export type Target = z.infer<typeof targetSchema>;

/** A standing fact every report reads first ("pulls sumo"). */
export const noteSchema = z.strictObject({
  athleteId: recordIdSchema,
  text: textSchema(500).pipe(z.string().min(1)),
  createdAt: z.iso.datetime(),
});
export type Note = z.infer<typeof noteSchema>;

export const IDEA_STATUSES = ['parked', 'tried', 'dropped'] as const;

/**
 * A training idea parked for a later block instead of changing the plan mid-block (coach,
 * 2026-12-06). Reports never read these: an idea isn't a fact about the athlete.
 */
export const ideaSchema = z.strictObject({
  athleteId: recordIdSchema,
  text: textSchema(500).pipe(z.string().min(1)),
  status: z.enum(IDEA_STATUSES),
  /** The day it was marked tried or dropped. */
  decidedOn: isoDateSchema.optional(),
  createdAt: z.iso.datetime(),
});
export type Idea = z.infer<typeof ideaSchema>;
