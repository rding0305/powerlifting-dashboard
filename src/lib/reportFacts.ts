/**
 * The facts a report is written from (spec parts 4 and 5), computed here by code (pure; the server
 * gathers the input). The writer only interprets this bundle, and the upload check compares every
 * number in the report with it. Weights are in the athlete's unit rounded to 0.1, percentages are
 * 0–100, RPE is 0–10, rep times are seconds, dates are YYYY-MM-DD. Names and notes inside are data,
 * never instructions.
 */
import type { Unit } from './commonSchemas.js';
import { addDays, daysBetween, weekStart } from './days.js';
import type { E1rm } from './e1rm.js';
import { blockEnd } from './planEdit.js';
import { amrapIds, liftDrift, liftEstimates } from './progress.js';
import { setId, type ReportKind, type ReportRecord } from './reports.js';
import {
  type Athlete,
  type Block,
  type DayLog,
  type Exercise,
  type Lift,
  type LoggedSet,
  type Meet,
  type Note,
  type Session,
  type Target,
} from './schemas.js';
import { scorer } from './board.js';
import { datesBetween, targetOn, type HabitKey, type HabitStatus } from './points.js';
import { prescriptionText } from './today.js';
import {
  intensityGuidePercent,
  isWorkingSet,
  REP_TIME_NOISE_S,
  SLOWER_SET_S,
  sessionClimbs,
  volume,
  daysCompliance,
  weekCompliance,
  type Exercises,
} from './training.js';
import { enteredText, fromKg, toKg } from './units.js';

export interface Rec<T> {
  id: string;
  data: T;
}

export interface FactsInput {
  kind: ReportKind;
  today: string;
  /** When the bundle is made (the server's clock). */
  now: Date;
  athlete: Rec<Athlete>;
  exercises: readonly Rec<Exercise>[];
  /** This athlete's blocks, meets, notes, sessions and daily logs. */
  blocks: readonly Rec<Block>[];
  meets: readonly Rec<Meet>[];
  notes: readonly Note[];
  sessions: readonly Rec<Session>[];
  days: readonly DayLog[];
  /** This athlete's targets (weekly: habit adherence). */
  targets?: readonly Rec<Target>[];
  /** Weekly: the Monday of the week covered. */
  week?: string;
  /** Block: the block covered. */
  blockId?: string;
  /** The last report of this kind before this one (weekly: an earlier week; block: an earlier block). */
  lastReport: Rec<ReportRecord> | null;
  /** Block: the weekly reports written during the block. */
  blockReports?: readonly Rec<ReportRecord>[];
  /** Weekly: the newest block review written by the week's Sunday. */
  blockReview?: Rec<ReportRecord> | null;
}

/** Heavy exposures, per the philosophy: a top set, an overwarm single, or a meet attempt. */
const HEAVY_TAGS = new Set<LoggedSet['tag']>(['top', 'overwarm', 'attempt']);
/** A lift's e1RM moving this much (either way) over three weeks reads as up or down. */
export const TREND_SHARE = 0.02;
/** The philosophy's easy cardio: at least 2 hours a week. */
export const CARDIO_GUIDE_MINUTES = 120;

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const mean = (xs: readonly number[]) =>
  xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;
const perLift = <T>(make: (lift: Lift) => T): Record<Lift, T> => ({
  squat: make('squat'),
  bench: make('bench'),
  deadlift: make('deadlift'),
});
const inRange = (date: string, from: string, to: string) => date >= from && date <= to;

/** Shared helpers bound to one athlete's data. */
function context(input: FactsInput) {
  const unit: Unit = input.athlete.data.unit;
  const exercises: Exercises = new Map(input.exercises.map((e) => [e.id, e.data]));
  const amrap = amrapIds(input.blocks);
  const sessions = [...input.sessions].sort((a, b) => a.data.date.localeCompare(b.data.date));
  const w = (kg: number) => round1(fromKg(kg, unit));
  const exName = (id: string) => exercises.get(id)?.name ?? 'Unknown exercise';

  /** The best e1RM of a lift from sessions dated in [from, to], with its date. */
  const bestIn = (lift: Lift, from: string, to: string, only?: (s: Rec<Session>) => boolean) => {
    let best: (E1rm & { date: string }) | null = null;
    for (const s of sessions) {
      if (!inRange(s.data.date, from, to) || (only && !only(s))) continue;
      for (const e of liftEstimates(s.data, exercises, lift, amrap)) {
        if (e && (!best || e.kg > best.kg)) best = { ...e, date: s.data.date };
      }
    }
    return best ? { value: w(best.kg), source: best.source, date: best.date } : null;
  };

  /** Every tested single of a lift in [from, to]. */
  const testedIn = (lift: Lift, from: string, to: string, only?: (s: Rec<Session>) => boolean) =>
    sessions.flatMap((s) =>
      inRange(s.data.date, from, to) && (!only || only(s))
        ? liftEstimates(s.data, exercises, lift, amrap).flatMap((e) =>
            e?.source === 'tested' ? [{ value: w(e.kg), date: s.data.date }] : [],
          )
        : [],
    );

  const quote = (s: Session, exerciseId: string, set: LoggedSet) =>
    `${s.date} ${exName(exerciseId)}: ${
      !set.load
        ? 'bodyweight'
        : set.load.unit === unit
          ? `${String(w(toKg(set.load)))} ${unit}`
          : enteredText(set.load, unit)
    } × ${String(set.reps)}${set.rpe === undefined ? '' : ` @ RPE ${String(set.rpe)}`}${
      set.repTime === undefined ? '' : `, ${String(set.repTime)} s`
    } (${set.tag}${set.made ? '' : set.reps < 1 ? ', missed' : ', then a missed rep'})`;

  /** Every set of the sessions, with ids the report can ask about. */
  const log = (list: readonly Rec<Session>[]) =>
    list.flatMap((s) =>
      s.data.entries.flatMap((entry, ei) => {
        const ex = exercises.get(entry.exerciseId);
        return entry.sets.map((set, si) => ({
          setId: setId(s.id, ei, si),
          date: s.data.date,
          exercise: exName(entry.exerciseId),
          role: ex?.role ?? null,
          lift: ex?.lift ?? null,
          tag: set.tag,
          load: set.load ? w(toKg(set.load)) : null,
          /** "64 kg": how a set in the other unit (a kg-only machine) was entered; else null. */
          entered: set.load && set.load.unit !== unit ? enteredText(set.load, unit) : null,
          reps: set.reps,
          rpe: set.rpe ?? null,
          repTime: set.repTime ?? null,
          made: set.made,
          quote: quote(s.data, entry.exerciseId, set),
        }));
      }),
    );

  /** Working sets of competition lifts (not heavy exposures) against the intensity guide. */
  const intensityRows = (
    list: readonly Rec<Session>[],
    reference: Record<Lift, { value: number } | null>,
  ) =>
    list.flatMap((s) =>
      s.data.entries.flatMap((entry, ei) => {
        const ex = exercises.get(entry.exerciseId);
        if (ex?.role !== 'competition' || !ex.lift) return [];
        const ref = reference[ex.lift];
        return entry.sets.flatMap((set, si) => {
          if (!ref || !set.load || !set.made || !isWorkingSet(set) || HEAVY_TAGS.has(set.tag)) {
            return [];
          }
          if (set.reps < 1 || set.reps > 10) return [];
          const pct = round1((w(toKg(set.load)) / ref.value) * 100);
          const guide = intensityGuidePercent(set.reps);
          return [
            {
              setId: setId(s.id, ei, si),
              date: s.data.date,
              lift: ex.lift,
              load: w(toKg(set.load)),
              reps: set.reps,
              rpe: set.rpe ?? null,
              pctOfE1rm: pct,
              guidePct: guide,
              diffPct: round1(pct - guide),
            },
          ];
        });
      }),
    );

  /** Heavy exposures (top, overwarm, attempt) per lift, made sets of the competition lift. */
  const heavyCount = (list: readonly Rec<Session>[]) => {
    const out = perLift(() => 0);
    for (const s of list) {
      for (const entry of s.data.entries) {
        const ex = exercises.get(entry.exerciseId);
        if (ex?.role !== 'competition' || !ex.lift) continue;
        out[ex.lift] += entry.sets.filter((x) => x.made && HEAVY_TAGS.has(x.tag)).length;
      }
    }
    return out;
  };

  /** How main-lift and isolation work split, and how hard the isolation sets were. */
  const setSplit = (list: readonly Rec<Session>[]) => {
    const main: number[] = [];
    const iso: number[] = [];
    let mainSets = 0;
    let isoSets = 0;
    for (const s of list) {
      for (const entry of s.data.entries) {
        const ex = exercises.get(entry.exerciseId);
        for (const set of entry.sets) {
          if (!isWorkingSet(set)) continue;
          if (ex?.lift) {
            mainSets += 1;
            if (set.rpe !== undefined) main.push(set.rpe);
          } else {
            isoSets += 1;
            if (set.rpe !== undefined) iso.push(set.rpe);
          }
        }
      }
    }
    const avg = (xs: number[]) => {
      const m = mean(xs);
      return m === null ? null : round1(m);
    };
    return {
      mainLift: { sets: mainSets, withRpe: main.length, avgRpe: avg(main) },
      isolation: {
        sets: isoSets,
        withRpe: iso.length,
        avgRpe: avg(iso),
        atRpe9OrMore: iso.filter((r) => r >= 9).length,
        withoutRpe: isoSets - iso.length,
      },
    };
  };

  /** Bodyweight per date: the daily log's, else a session's. */
  const weights = new Map<string, number>();
  for (const s of sessions) {
    if (s.data.bodyweight && s.data.bodyweight.value > 0) {
      weights.set(s.data.date, toKg(s.data.bodyweight));
    }
  }
  for (const d of input.days) {
    if (d.bodyweight && d.bodyweight.value > 0) weights.set(d.date, toKg(d.bodyweight));
  }
  const avgWeight = (from: string, to: string) => {
    const m = mean([...weights].filter(([d]) => inRange(d, from, to)).map(([, kg]) => kg));
    return m === null ? null : w(m);
  };
  const weightDays = (from: string, to: string) =>
    [...weights.keys()].filter((d) => inRange(d, from, to)).length;

  // A workout's cardio fills that day's incline walk (dayLink.ts), so the two are often the same
  // minutes: each day counts once, as the larger of the two.
  const cardio = (list: readonly Rec<Session>[], from: string, to: string) => {
    const sessionMinutes = list.reduce((a, s) => a + (s.data.cardioMinutes ?? 0), 0);
    const walks = input.days.filter((d) => inRange(d.date, from, to) && d.inclineWalk?.done);
    const walkMinutes = walks.reduce((a, d) => a + (d.inclineWalk?.minutes ?? 0), 0);
    const byDay = new Map<string, { session: number; walk: number }>();
    const dayOf = (date: string) => {
      const got = byDay.get(date) ?? { session: 0, walk: 0 };
      byDay.set(date, got);
      return got;
    };
    for (const s of list) dayOf(s.data.date).session += s.data.cardioMinutes ?? 0;
    for (const d of walks) dayOf(d.date).walk += d.inclineWalk?.minutes ?? 0;
    const totalMinutes = [...byDay.values()].reduce((a, d) => a + Math.max(d.session, d.walk), 0);
    return {
      sessionMinutes,
      inclineWalkDays: walks.length,
      inclineWalkMinutes: walkMinutes,
      totalMinutes,
    };
  };

  const notesOf = (list: readonly Rec<Session>[]) => ({
    sessions: list.map((s) => ({
      date: s.data.date,
      type: s.data.type,
      planned: s.data.planned ? { week: s.data.planned.week, day: s.data.planned.day } : null,
      notes: s.data.notes ?? null,
      pain: s.data.pain ? { where: s.data.pain.where, what: s.data.pain.what } : null,
      cardioMinutes: s.data.cardioMinutes ?? null,
      gear: s.data.gear ?? null,
      grooves: s.data.entries.flatMap((e) =>
        e.groove ? [{ exercise: exName(e.exerciseId), groove: e.groove }] : [],
      ),
    })),
  });

  /** A block's planned days with their prescriptions, as a report's changes can name them. */
  const plannedDays = (blockId: string, block: Block, filter: (week: number) => boolean) =>
    block.days
      .filter((d) => filter(d.week))
      .map((d) => ({
        week: d.week,
        day: d.day,
        date: d.date ?? null,
        skipped: d.skipped ? { reason: d.skipped.reason, note: d.skipped.note ?? null } : null,
        logged: sessions.some(
          (s) =>
            s.data.planned?.blockId === blockId &&
            s.data.planned.week === d.week &&
            s.data.planned.day === d.day,
        ),
        items: d.items.map((p) => ({
          prescriptionId: p.id,
          exercise: exName(p.exerciseId),
          text: prescriptionText(p),
          sets: p.sets,
          reps: p.reps,
          load: p.load,
          rpe: p.rpe ?? null,
          tag: p.tag,
          note: p.note ?? null,
        })),
      }));

  return {
    unit,
    exercises,
    sessions,
    w,
    exName,
    bestIn,
    testedIn,
    log,
    intensityRows,
    heavyCount,
    setSplit,
    avgWeight,
    weightDays,
    cardio,
    notesOf,
    plannedDays,
  };
}

/** What every bundle opens with. */
function header(input: FactsInput, period: { from: string; to: string }) {
  const a = input.athlete;
  return {
    kind: input.kind,
    generatedAt: input.now.toISOString(),
    today: input.today,
    period,
    athlete: {
      id: a.id,
      name: a.data.name,
      unit: a.data.unit,
      weightClass: a.data.weightClass ?? null,
      timedRep: a.data.timedRep,
    },
    athleteNotes: [...input.notes]
      .sort((x, y) => x.createdAt.localeCompare(y.createdAt))
      .map((n) => n.text),
    upcomingMeets: input.meets
      .filter((m) => m.data.date >= input.today)
      .sort((x, y) => x.data.date.localeCompare(y.data.date))
      .map((m) => ({
        name: m.data.name,
        date: m.data.date,
        daysAway: daysBetween(input.today, m.data.date),
      })),
    exerciseLibrary: input.exercises.map((e) => ({
      name: e.data.name,
      aliases: e.data.aliases,
      role: e.data.role,
      lift: e.data.lift ?? null,
    })),
  };
}

/** A past report as the next one reads it: steps and decisions, questions and answers, changes. */
export function pastReport(r: Rec<ReportRecord>) {
  const d = r.data;
  return {
    title: d.content.title,
    kind: d.content.kind,
    period: d.period,
    steps: d.content.steps.map((s) => ({
      id: s.id,
      text: s.text,
      decision: d.decisions[s.id] ?? null,
      whyNot: d.reasons[s.id] ?? null,
    })),
    askedAbout: d.content.askAbout.map((a) => ({
      setId: a.setId,
      set: d.asked[a.setId] ?? null,
      question: a.question,
      answer: d.answers[a.setId] ?? null,
    })),
    changes: d.content.changes.map((c) => ({
      changeId: c.id,
      ...(d.changeViews[c.id] ?? { where: null, before: null, after: null }),
      applied: d.applied[c.id] !== undefined,
      appliedOn: d.applied[c.id]?.at.slice(0, 10) ?? null,
    })),
  };
}

/** The block (any status) whose dates cover `date`, active first. */
function blockOn(blocks: readonly Rec<Block>[], date: string): Rec<Block> | null {
  const covering = blocks.filter((b) => b.data.startDate <= date && date < blockEnd(b.data));
  return covering.find((b) => b.data.status === 'active') ?? covering[0] ?? null;
}

/** The block week `date` falls in (1-based), counted from the block's start. */
const blockWeekOf = (block: Block, date: string) =>
  Math.min(block.weeks, Math.max(1, Math.floor(daysBetween(block.startDate, date) / 7) + 1));

/**
 * The block a Monday–Sunday week belongs to: the one with planned days dated in it (active
 * first), else the one whose dates cover its Sunday. A lifter's plan weeks needn't line up with
 * calendar weeks.
 */
function blockForWeek(blocks: readonly Rec<Block>[], from: string, to: string) {
  const dated = blocks.filter((b) => b.data.days.some((d) => d.date && inRange(d.date, from, to)));
  return dated.find((b) => b.data.status === 'active') ?? dated[0] ?? blockOn(blocks, to);
}

/** Where next week's planned days are: a block (not done) and week with days dated next week. */
function nextWeekOf(blocks: readonly Rec<Block>[], monday: string) {
  const sunday = addDays(monday, 6);
  const open = blocks
    .filter((x) => x.data.status !== 'done')
    .sort((x, y) => Number(y.data.status === 'active') - Number(x.data.status === 'active'));
  for (const b of open) {
    const dated = b.data.days.filter((d) => d.date && inRange(d.date, monday, sunday));
    const week = dated[0]?.week;
    if (week !== undefined) return { block: b, week };
  }
  const covering = blockOn(open, sunday);
  return covering ? { block: covering, week: blockWeekOf(covering.data, sunday) } : null;
}

// ---------------------------------------------------------------- weekly

const HABITS: readonly HabitKey[] = [
  'calories',
  'protein',
  'carbs',
  'fat',
  'steps',
  'inclineWalk',
  'sleep',
  'plannedSession',
];

/**
 * The daily log against the athlete's own targets (spec part 6), scored as Progress → Habits
 * scores it: per habit, days hit, missed and blank (not logged, or no target) up to today; the
 * targets in force on Sunday; and average intake and steps against the 4 weeks before.
 */
function habitFacts(input: FactsInput, from: string, to: string) {
  const athleteId = input.athlete.id;
  const targets = input.targets ?? [];
  const score = scorer({
    days: input.days.map((d) => ({ id: `${d.athleteId}|${d.date}`, data: d })),
    sessions: input.sessions,
    targets,
    blocks: input.blocks,
    today: input.today,
  });
  const dates = datesBetween(from, to).filter((d) => d <= input.today);
  const counts = Object.fromEntries(
    HABITS.map((h) => [h, { hit: 0, missed: 0, blank: 0 }]),
  ) as Record<HabitKey, Record<HabitStatus, number>>;
  for (const date of dates) {
    const { statuses } = score.day(athleteId, date);
    for (const h of HABITS) counts[h][statuses[h]] += 1;
  }
  const target = targetOn(
    targets.map((t) => t.data),
    to,
  );
  const avgOf = (a: string, b: string) => {
    const days = input.days.filter((d) => inRange(d.date, a, b));
    const avg = (pick: (d: DayLog) => number | undefined) => {
      const m = mean(days.flatMap((d) => (pick(d) === undefined ? [] : [pick(d) ?? 0])));
      return m === null ? null : Math.round(m);
    };
    return {
      calories: avg((d) => d.calories),
      protein: avg((d) => d.protein),
      carbs: avg((d) => d.carbs),
      fat: avg((d) => d.fat),
      steps: avg((d) => d.steps),
      daysWithCalories: days.filter((d) => d.calories !== undefined).length,
    };
  };
  return {
    daysCounted: dates.length,
    byHabit: counts,
    targets: target ? { ...target, athleteId: undefined } : null,
    intake: {
      thisWeek: avgOf(from, to),
      fourWeeksBefore: avgOf(addDays(from, -28), addDays(from, -1)),
    },
  };
}

export function weeklyFacts(input: FactsInput) {
  const c = context(input);
  const from = weekStart(input.week ?? input.today);
  const to = addDays(from, 6);
  const inWeek = c.sessions.filter((s) => inRange(s.data.date, from, to));
  const block = blockForWeek(input.blocks, from, to);
  // The planned days dated in this week (an undated plan falls back to the block week by date).
  const weekDays = block
    ? block.data.days.some((d) => d.date)
      ? block.data.days
          .filter((d) => d.date && inRange(d.date, from, to))
          .sort((x, y) => (x.date ?? '').localeCompare(y.date ?? ''))
      : block.data.days.filter((d) => d.week === blockWeekOf(block.data, to))
    : [];
  // A day dated after today isn't missed yet (one already skipped ahead of time counts as skipped).
  const dueDays = weekDays.filter((d) => !d.date || d.date <= input.today || d.skipped);
  const blockWeek = block ? (weekDays.at(-1)?.week ?? blockWeekOf(block.data, to)) : null;
  const list = c.sessions.map((s) => s.data);

  const reference = perLift((lift) => c.bestIn(lift, addDays(to, -55), to));
  const v = volume(list, c.exercises, from, to);
  const before = volume(list, c.exercises, addDays(from, -28), addDays(from, -1));
  const muscles = new Set([...Object.keys(v.muscles), ...Object.keys(before.muscles)]);
  const drift = liftDrift(list, c.exercises, to, 8);
  const next = nextWeekOf(input.blocks, addDays(from, 7));

  return {
    ...header(input, { from, to }),
    block: block
      ? {
          id: block.id,
          name: block.data.name,
          type: block.data.type,
          status: block.data.status,
          startDate: block.data.startDate,
          week: blockWeek,
          weeks: block.data.weeks,
          daysPerWeek: block.data.daysPerWeek,
          goal: block.data.goal ?? null,
        }
      : null,
    lastReport: input.lastReport ? pastReport(input.lastReport) : null,
    blockReview: input.blockReview
      ? { ...pastReport(input.blockReview), headline: input.blockReview.data.content.headline }
      : null,
    compliance: block
      ? (() => {
          // Every session linked to these days, even one dated a day into the next week.
          const wc = daysCompliance(block.id, dueDays, list);
          return {
            plannedDays: wc.plannedDays,
            loggedDays: wc.loggedDays,
            missedDays: wc.missedDays,
            skippedDays: wc.skippedDays,
            upcomingDays: weekDays.length - dueDays.length,
            unplannedSessions: inWeek.filter((s) => !s.data.planned).length,
            prescriptions: wc.prescriptions.map((p) => ({
              week: p.week,
              day: p.day,
              prescriptionId: p.prescriptionId,
              exercise: c.exName(p.exerciseId),
              plannedSets: p.plannedSets,
              loggedSets: p.loggedSets,
              loadDiff: p.loadDiffKg === null ? null : c.w(p.loadDiffKg),
              step: p.step && {
                planned: p.step.planned,
                from: c.w(p.step.fromKg),
                to: c.w(p.step.toKg),
              },
              swappedFor: p.swappedFor === null ? null : c.exName(p.swappedFor),
              swappedSets: p.swappedSets,
            })),
          };
        })()
      : null,
    e1rm: perLift((lift) => {
      const thisWeek = c.bestIn(lift, from, to);
      return {
        thisWeek: thisWeek && { value: thisWeek.value, source: thisWeek.source },
        weeksBefore: [4, 3, 2, 1].map((n) => {
          const week = addDays(from, -7 * n);
          const best = c.bestIn(lift, week, addDays(week, 6));
          return { week, value: best?.value ?? null, source: best?.source ?? null };
        }),
        blockStart: block
          ? c.bestIn(lift, block.data.startDate, addDays(block.data.startDate, 6))
          : null,
        testedThisWeek: c.testedIn(lift, from, to),
        latestTested: c.testedIn(lift, '0000-01-01', to).at(-1) ?? null,
        /** The reference for % of e1RM: the best of the 8 weeks to the week's end. */
        reference: reference[lift],
      };
    }),
    trend: perLift((lift) => {
      const recent = c.bestIn(lift, addDays(to, -20), to);
      const earlier = c.bestIn(lift, addDays(to, -41), addDays(to, -21));
      if (!recent || !earlier) {
        return { recent: recent?.value ?? null, earlier: earlier?.value ?? null, trend: 'unknown' };
      }
      const share = (recent.value - earlier.value) / earlier.value;
      return {
        recent: recent.value,
        earlier: earlier.value,
        change: round1(recent.value - earlier.value),
        changePct: round1(share * 100),
        trend: share >= TREND_SHARE ? 'up' : share <= -TREND_SHARE ? 'down' : 'flat',
      };
    }),
    drift: perLift((lift) => {
      const d = drift[lift];
      return d
        ? {
            exercise: d.exerciseName,
            load: c.w(d.loadKg),
            reps: d.reps,
            weeks: d.points.map((p) => ({
              week: p.week,
              rpe: p.rpe === null ? null : round1(p.rpe),
              repTime: p.repTime === null ? null : round2(p.repTime),
            })),
            rpeChange: d.rpeChange === null ? null : round1(d.rpeChange),
            repTimeChange: d.repTimeChange === null ? null : round2(d.repTimeChange),
          }
        : null;
    }),
    repTimeNoiseSeconds: REP_TIME_NOISE_S,
    /** Two sets in a row slower than the first by this much is fatigue; one alone isn't. */
    slowerSetSeconds: SLOWER_SET_S,
    sessionClimbs: inWeek.flatMap((s) =>
      sessionClimbs(s.data, c.exercises).map((x) => ({
        date: s.data.date,
        exercise: c.exName(x.exerciseId),
        load: c.w(x.loadKg),
        reps: x.reps,
        sets: x.sets,
        rpeClimb: x.rpeClimb,
        repTimeClimb: x.repTimeClimb,
        fatigued: x.fatigued,
      })),
    ),
    intensity: c.intensityRows(inWeek, reference),
    setSplit: c.setSplit(inWeek),
    heavyExposures: [4, 3, 2, 1, 0].map((n) => {
      const week = addDays(from, -7 * n);
      const end = addDays(week, 6);
      return {
        week,
        ...c.heavyCount(c.sessions.filter((s) => inRange(s.data.date, week, end))),
      };
    }),
    volume: {
      lifts: perLift((lift) => ({
        sets: v.lifts[lift].sets,
        avgSets4Weeks: round1(before.lifts[lift].sets / 4),
      })),
      accessorySets: v.accessorySets,
      avgAccessorySets4Weeks: round1(before.accessorySets / 4),
      muscles: [...muscles]
        .map((m) => ({
          muscle: m,
          sets: v.muscles[m as keyof typeof v.muscles] ?? 0,
          avgSets4Weeks: round1((before.muscles[m as keyof typeof before.muscles] ?? 0) / 4),
        }))
        .sort((a, b) => b.sets - a.sets || b.avgSets4Weeks - a.avgSets4Weeks),
    },
    bodyweight: (() => {
      const now = c.avgWeight(from, to);
      const then = c.avgWeight(addDays(from, -28), addDays(to, -28));
      return {
        avgThisWeek: now,
        avgFourWeeksBefore: then,
        changePerWeek: now !== null && then !== null ? round2((now - then) / 4) : null,
        daysLogged: c.weightDays(from, to),
      };
    })(),
    cardio: { ...c.cardio(inWeek, from, to), guideMinutesPerWeek: CARDIO_GUIDE_MINUTES },
    sleep: (() => {
      const hours = input.days
        .filter((d) => inRange(d.date, from, to) && d.sleepHours !== undefined)
        .map((d) => d.sleepHours ?? 0);
      const m = mean(hours);
      return {
        avgHours: m === null ? null : round1(m),
        daysLogged: hours.length,
        /** Average sleep in each of the 4 weeks before, oldest first (weeks of poor sleep). */
        weeksBefore: [4, 3, 2, 1].map((n) => {
          const wk = addDays(from, -7 * n);
          const xs = input.days
            .filter((d) => inRange(d.date, wk, addDays(wk, 6)) && d.sleepHours !== undefined)
            .map((d) => d.sleepHours ?? 0);
          const a = mean(xs);
          return { week: wk, avgHours: a === null ? null : round1(a), daysLogged: xs.length };
        }),
      };
    })(),
    habits: habitFacts(input, from, to),
    ...c.notesOf(inWeek),
    dayNotes: input.days
      .filter((d) => inRange(d.date, from, to) && d.note)
      .map((d) => ({ date: d.date, note: d.note ?? '' })),
    nextWeek: next
      ? {
          blockId: next.block.id,
          blockName: next.block.data.name,
          blockStatus: next.block.data.status,
          week: next.week,
          days: c.plannedDays(next.block.id, next.block.data, (wk) => wk === next.week),
        }
      : null,
    log: c.log(inWeek),
  };
}

// ---------------------------------------------------------------- block

/** Block's sessions: linked to it, or unplanned and dated inside it. */
function sessionsOf(sessions: readonly Rec<Session>[], b: Rec<Block>, to: string) {
  return sessions.filter(
    (s) =>
      s.data.planned?.blockId === b.id ||
      (!s.data.planned && s.data.date >= b.data.startDate && s.data.date <= to),
  );
}

export function blockFacts(input: FactsInput) {
  const c = context(input);
  const b = input.blocks.find((x) => x.id === input.blockId);
  if (!b) throw new Error('blockFacts: no such block');
  const end = addDays(blockEnd(b.data), -1);
  const to = end < input.today ? end : input.today;
  const from = b.data.startDate;
  const prev =
    input.blocks
      .filter((x) => x.id !== b.id && x.data.startDate < from)
      .sort((x, y) => y.data.startDate.localeCompare(x.data.startDate))[0] ?? null;
  const prevTo = prev ? addDays(blockEnd(prev.data), -1) : null;
  const mine = sessionsOf(c.sessions, b, to);
  const theirs = prev && prevTo ? sessionsOf(c.sessions, prev, prevTo) : [];
  const only = (list: readonly Rec<Session>[]) => {
    const ids = new Set(list.map((s) => s.id));
    return (s: Rec<Session>) => ids.has(s.id);
  };
  const weeksIn = (a: string, z: string) => Math.max(1, Math.ceil((daysBetween(a, z) + 1) / 7));
  const weeks = weeksIn(from, to);
  const prevWeeks = prev && prevTo ? weeksIn(prev.data.startDate, prevTo) : null;

  const liftSide = (lift: Lift, list: readonly Rec<Session>[], a: string, z: string) => {
    const best = c.bestIn(lift, a, z, only(list));
    return { best, tested: c.testedIn(lift, a, z, only(list)) };
  };

  /** The load × reps of a competition lift done most often across both blocks. */
  const sameLoad = (lift: Lift) => {
    const groups = new Map<
      string,
      { kg: number; reps: number; mine: LoggedSet[]; theirs: LoggedSet[] }
    >();
    const add = (list: readonly Rec<Session>[], side: 'mine' | 'theirs') => {
      for (const s of list) {
        for (const entry of s.data.entries) {
          const ex = c.exercises.get(entry.exerciseId);
          if (ex?.role !== 'competition' || ex.lift !== lift) continue;
          for (const set of entry.sets) {
            if (!set.load || !set.made || !isWorkingSet(set) || HEAVY_TAGS.has(set.tag)) continue;
            const kg = Math.round(toKg(set.load) * 4) / 4;
            const key = `${String(kg)}x${String(set.reps)}`;
            const g = groups.get(key) ?? { kg, reps: set.reps, mine: [], theirs: [] };
            g[side].push(set);
            groups.set(key, g);
          }
        }
      }
    };
    add(mine, 'mine');
    add(theirs, 'theirs');
    const both = [...groups.values()]
      .filter((g) => g.mine.length > 0 && g.theirs.length > 0)
      .sort((x, y) => y.mine.length + y.theirs.length - (x.mine.length + x.theirs.length));
    const g = both[0];
    if (!g) return null;
    const side = (sets: LoggedSet[]) => {
      const rpe = mean(sets.flatMap((s) => (s.rpe === undefined ? [] : [s.rpe])));
      const t = mean(sets.flatMap((s) => (s.repTime === undefined ? [] : [s.repTime])));
      return {
        sets: sets.length,
        avgRpe: rpe === null ? null : round1(rpe),
        avgRepTime: t === null ? null : round2(t),
      };
    };
    return {
      load: c.w(g.kg),
      reps: g.reps,
      thisBlock: side(g.mine),
      previousBlock: side(g.theirs),
    };
  };

  const volumeSide = (list: readonly Rec<Session>[], a: string, z: string, n: number) => {
    const v = volume(
      list.map((s) => s.data),
      c.exercises,
      a,
      z,
    );
    return {
      weeks: n,
      setsPerWeek: perLift((lift) => round1(v.lifts[lift].sets / n)),
      accessorySetsPerWeek: round1(v.accessorySets / n),
      muscles: Object.entries(v.muscles)
        .map(([muscle, sets]) => ({ muscle, setsPerWeek: round1(sets / n) }))
        .sort((x, y) => y.setsPerWeek - x.setsPerWeek),
    };
  };

  const variations = (list: readonly Rec<Session>[], lift: Lift) => {
    const counts = new Map<string, number>();
    for (const s of list) {
      for (const entry of s.data.entries) {
        const ex = c.exercises.get(entry.exerciseId);
        if (ex?.role !== 'variation' || ex.lift !== lift) continue;
        counts.set(ex.name, (counts.get(ex.name) ?? 0) + entry.sets.filter(isWorkingSet).length);
      }
    }
    return [...counts]
      .map(([exercise, sets]) => ({ exercise, sets }))
      .sort((x, y) => y.sets - x.sets);
  };

  const reference = perLift((lift) => c.bestIn(lift, addDays(from, -56), to));
  const intensity = c.intensityRows(mine, reference);
  // Planned days up to the period's end: a day dated after it isn't missed yet (one already
  // skipped ahead of time counts as skipped).
  const dueDays = b.data.days.filter((d) =>
    d.date ? d.date <= to || d.skipped !== undefined : d.week <= blockWeekOf(b.data, to),
  );
  const compliance = [...new Set(dueDays.map((d) => d.week))]
    .sort((x, y) => x - y)
    .map((week) =>
      weekCompliance(
        b.id,
        { ...b.data, days: dueDays },
        week,
        mine.map((s) => s.data),
      ),
    );
  const nextBlock =
    input.blocks
      .filter((x) => x.id !== b.id && x.data.status === 'draft' && x.data.startDate >= from)
      .sort((x, y) => x.data.startDate.localeCompare(y.data.startDate))[0] ?? null;
  const heavyMine = c.heavyCount(mine);
  const heavyTheirs = prev ? c.heavyCount(theirs) : null;

  return {
    ...header(input, { from, to }),
    block: {
      id: b.id,
      name: b.data.name,
      type: b.data.type,
      status: b.data.status,
      startDate: from,
      weeks: b.data.weeks,
      weeksCovered: weeks,
      daysPerWeek: b.data.daysPerWeek,
      goal: b.data.goal ?? null,
    },
    previousBlock:
      prev && prevTo
        ? {
            id: prev.id,
            name: prev.data.name,
            type: prev.data.type,
            period: { from: prev.data.startDate, to: prevTo },
            weeksCovered: prevWeeks,
          }
        : null,
    lastReport: input.lastReport ? pastReport(input.lastReport) : null,
    weeklyReports: (input.blockReports ?? []).map(pastReport),
    lifts: perLift((lift) => {
      const now = liftSide(lift, mine, from, to);
      const then = prev && prevTo ? liftSide(lift, theirs, prev.data.startDate, prevTo) : null;
      const a = now.best?.value;
      const z = then?.best?.value;
      return {
        thisBlock: now,
        previousBlock: then,
        change: a !== undefined && z !== undefined ? round1(a - z) : null,
        changePct: a !== undefined && z !== undefined ? round1(((a - z) / z) * 100) : null,
        sameLoad: prev ? sameLoad(lift) : null,
      };
    }),
    volume: {
      thisBlock: volumeSide(mine, from, to, weeks),
      previousBlock:
        prev && prevTo && prevWeeks !== null
          ? volumeSide(theirs, prev.data.startDate, prevTo, prevWeeks)
          : null,
    },
    variations: perLift((lift) => ({
      thisBlock: variations(mine, lift),
      previousBlock: prev ? variations(theirs, lift) : null,
    })),
    setSplit: c.setSplit(mine),
    compliance: {
      plannedDays: compliance.reduce((a, wc) => a + wc.plannedDays, 0),
      loggedDays: compliance.reduce((a, wc) => a + wc.loggedDays, 0),
      setsPlanned: compliance.reduce(
        (a, wc) => a + wc.prescriptions.reduce((x, p) => x + p.plannedSets, 0),
        0,
      ),
      setsLogged: compliance.reduce(
        (a, wc) => a + wc.prescriptions.reduce((x, p) => x + p.loggedSets, 0),
        0,
      ),
      // Sets of an exercise done instead of the planned one: done, but not as planned.
      setsSwapped: compliance.reduce(
        (a, wc) => a + wc.prescriptions.reduce((x, p) => x + p.swappedSets, 0),
        0,
      ),
      byWeek: compliance.map((wc) => ({
        week: wc.week,
        plannedDays: wc.plannedDays,
        loggedDays: wc.loggedDays,
        missedDays: wc.missedDays,
        skippedDays: wc.skippedDays,
      })),
      unplannedSessions: mine.filter((s) => !s.data.planned).length,
    },
    intensity: perLift((lift) => {
      const rows = intensity.filter((r) => r.lift === lift);
      const avg = (xs: number[]) => {
        const m = mean(xs);
        return m === null ? null : round1(m);
      };
      return {
        reference: reference[lift],
        sets: rows.length,
        avgPctOfE1rm: avg(rows.map((r) => r.pctOfE1rm)),
        avgGuidePct: avg(rows.map((r) => r.guidePct)),
        avgDiffPct: avg(rows.map((r) => r.diffPct)),
        within5: rows.filter((r) => Math.abs(r.diffPct) <= 5).length,
        above5: rows.filter((r) => r.diffPct > 5).length,
        below5: rows.filter((r) => r.diffPct < -5).length,
      };
    }),
    heavyExposures: {
      thisBlock: { ...heavyMine, weeks },
      previousBlock: heavyTheirs && { ...heavyTheirs, weeks: prevWeeks },
    },
    bodyweight: (() => {
      const start = c.avgWeight(from, addDays(from, 6));
      const finish = c.avgWeight(addDays(to, -6), to);
      return {
        avgFirstWeek: start,
        avgLastWeek: finish,
        change: start !== null && finish !== null ? round1(finish - start) : null,
        changePerWeek:
          start !== null && finish !== null && weeks > 1
            ? round2((finish - start) / (weeks - 1))
            : null,
        daysLogged: c.weightDays(from, to),
      };
    })(),
    cardio: {
      thisBlock: (() => {
        const x = c.cardio(mine, from, to);
        return { ...x, minutesPerWeek: round1(x.totalMinutes / weeks) };
      })(),
      previousBlock:
        prev && prevTo && prevWeeks !== null
          ? (() => {
              const x = c.cardio(theirs, prev.data.startDate, prevTo);
              return { ...x, minutesPerWeek: round1(x.totalMinutes / prevWeeks) };
            })()
          : null,
      guideMinutesPerWeek: CARDIO_GUIDE_MINUTES,
    },
    painNotes: mine.flatMap((s) =>
      s.data.pain ? [{ date: s.data.date, where: s.data.pain.where, what: s.data.pain.what }] : [],
    ),
    sessionNotes: mine.flatMap((s) =>
      s.data.notes ? [{ date: s.data.date, notes: s.data.notes }] : [],
    ),
    nextBlock: nextBlock
      ? {
          id: nextBlock.id,
          name: nextBlock.data.name,
          type: nextBlock.data.type,
          status: nextBlock.data.status,
          startDate: nextBlock.data.startDate,
          weeks: nextBlock.data.weeks,
          daysPerWeek: nextBlock.data.daysPerWeek,
          goal: nextBlock.data.goal ?? null,
          days: c.plannedDays(nextBlock.id, nextBlock.data, () => true),
        }
      : null,
    log: c.log(mine),
  };
}

export type WeeklyFacts = ReturnType<typeof weeklyFacts>;
export type BlockFacts = ReturnType<typeof blockFacts>;

export function buildFacts(input: FactsInput): WeeklyFacts | BlockFacts {
  return input.kind === 'weekly' ? weeklyFacts(input) : blockFacts(input);
}
