/**
 * Progress insights for one athlete: tested maxes and estimates (split by knee sleeves for
 * squat), how well estimates matched the next test, speed against load, slowdown across
 * back-offs, logging coverage and the bodyweight trend. Pure functions; the screens draw them.
 */
import type { Unit } from './commonSchemas.js';
import { addDays, weekStart } from './days.js';
import { bestE1rm } from './e1rm.js';
import { blockEnd } from './planEdit.js';
import { blockBests, liftEstimates, weeksBetween, type BlockBest, type Rec } from './progress.js';
import { LIFTS, type Block, type DayLog, type Lift, type Muscle, type Session } from './schemas.js';
import { isWorkingSet, volume, type Exercises } from './training.js';
import { fromKg, toKg } from './units.js';

const round1 = (n: number) => Math.round(n * 10) / 10;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const quarter = (n: number) => Math.round(n * 4) / 4;
const inUnit = (w: { value: number; unit: Unit }, unit: Unit) => quarter(fromKg(toKg(w), unit));

/** Stiff knee sleeves change what a squat number means; everything else is grouped together. */
export const isStiff = (s: Session) => s.gear?.sleeves === 'stiff';

export interface TestPoint {
  date: string;
  value: number;
  kind: 'meet' | 'gym';
  stiff: boolean;
}
export interface EstimatePoint {
  week: string;
  value: number;
  stiff: boolean;
}

/** Tested singles (best per day) and weekly best estimates from sets with an RPE. */
export function liftHistory(
  sessions: readonly Session[],
  exercises: Exercises,
  lift: Lift,
  unit: Unit,
  amrap: ReadonlySet<string>,
): { tests: TestPoint[]; estimates: EstimatePoint[] } {
  const tests: TestPoint[] = [];
  const weekly = new Map<string, EstimatePoint>();
  for (const s of [...sessions].sort((a, b) => a.date.localeCompare(b.date))) {
    const all = liftEstimates(s, exercises, lift, amrap);
    const tested = bestE1rm(all.filter((e) => e?.source === 'tested'));
    if (tested) {
      tests.push({
        date: s.date,
        value: round1(fromKg(tested.kg, unit)),
        kind: s.type === 'meet' ? 'meet' : 'gym',
        stiff: lift === 'squat' && isStiff(s),
      });
    }
    // Sleeves are noted per session but only change what a squat means.
    const stiff = lift === 'squat' && isStiff(s);
    const est = bestE1rm(all.filter((e) => e !== null && e.source !== 'tested'));
    if (est) {
      const week = weekStart(s.date);
      const key = `${week}|${String(stiff)}`;
      const value = round1(fromKg(est.kg, unit));
      const had = weekly.get(key);
      if (!had || value > had.value) weekly.set(key, { week, value, stiff });
    }
  }
  return {
    tests,
    estimates: [...weekly.values()].sort((a, b) => a.week.localeCompare(b.week)),
  };
}

export interface EstimateCheck {
  date: string;
  tested: number;
  estimate: number;
  estimateWeek: string;
  /** (estimate − tested) ÷ tested, in percent, one decimal. */
  diffPct: number;
}

/**
 * For each test, the latest estimate in the 16 weeks before it against what was lifted. With
 * `sameGear`, only estimates in the same sleeves count (squat).
 */
export function estimateCheck(
  h: { tests: TestPoint[]; estimates: EstimatePoint[] },
  sameGear: boolean,
): EstimateCheck[] {
  return h.tests.flatMap((t) => {
    const from = addDays(weekStart(t.date), -16 * 7);
    const before = h.estimates.filter(
      (e) => e.week >= from && e.week < weekStart(t.date) && (!sameGear || e.stiff === t.stiff),
    );
    const last = before[before.length - 1];
    if (!last) return [];
    return [
      {
        date: t.date,
        tested: t.value,
        estimate: last.value,
        estimateWeek: last.week,
        diffPct: round1(((last.value - t.value) / t.value) * 100),
      },
    ];
  });
}

export interface SpeedPoint {
  date: string;
  load: number;
  reps: number;
  repTime: number;
  stiff: boolean;
  /** A near-max single (RPE 9.5 or more, or an attempt): rep time shoots up there. */
  max: boolean;
}

/** Every made, timed set of the competition lift, any rep count (the time is its timed rep). */
export function timedSets(
  sessions: readonly Session[],
  exercises: Exercises,
  lift: Lift,
  unit: Unit,
): SpeedPoint[] {
  const out: SpeedPoint[] = [];
  for (const s of sessions) {
    for (const e of s.entries) {
      const ex = exercises.get(e.exerciseId);
      if (ex?.role !== 'competition' || ex.lift !== lift) continue;
      for (const set of e.sets) {
        if (set.reps < 1 || !set.made || !set.load || set.repTime === undefined) continue;
        out.push({
          date: s.date,
          load: inUnit(set.load, unit),
          reps: set.reps,
          repTime: set.repTime,
          stiff: lift === 'squat' && isStiff(s),
          max: set.reps === 1 && (set.tag === 'attempt' || (set.rpe ?? 0) >= 9.5),
        });
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.load - b.load || a.reps - b.reps);
}

/** Every made, timed single of the competition lift. */
export function speedPoints(
  sessions: readonly Session[],
  exercises: Exercises,
  lift: Lift,
  unit: Unit,
): SpeedPoint[] {
  return timedSets(sessions, exercises, lift, unit).filter((p) => p.reps === 1);
}

export interface RepeatSet {
  load: number;
  reps: number;
  /** Different days this load × reps was timed. */
  days: number;
  /** The latest of those days. */
  last: string;
}

/**
 * Load × reps timed on at least two different days, the most recently timed first (then the most
 * days, then the heaviest): the ones worth following over time. Several sets on one day count
 * once.
 */
export function repeatSets(points: readonly SpeedPoint[]): RepeatSet[] {
  const days = new Map<string, Set<string>>();
  for (const p of points) {
    const k = `${String(p.load)}x${String(p.reps)}`;
    days.set(k, (days.get(k) ?? new Set()).add(p.date));
  }
  return [...days]
    .filter(([, d]) => d.size >= 2)
    .map(([k, d]) => {
      const [load = '0', reps = '0'] = k.split('x');
      return {
        load: Number(load),
        reps: Number(reps),
        days: d.size,
        last: [...d].sort().at(-1) ?? '',
      };
    })
    .sort(
      (a, b) =>
        b.last.localeCompare(a.last) || b.days - a.days || b.load - a.load || a.reps - b.reps,
    );
}

export interface SpeedFit {
  slope: number;
  intercept: number;
  /** The loads the line was drawn through. */
  lo: number;
  hi: number;
}

/** The straight line through rep time against load: needs 3 points at 2 or more loads. */
function fitSpeed(points: readonly SpeedPoint[]): SpeedFit | null {
  const loads = points.map((p) => p.load);
  if (points.length < 3 || new Set(loads).size < 2) return null;
  const mx = loads.reduce((a, b) => a + b, 0) / points.length;
  const my = points.reduce((a, p) => a + p.repTime, 0) / points.length;
  const sxy = points.reduce((a, p) => a + (p.load - mx) * (p.repTime - my), 0);
  const sxx = points.reduce((a, p) => a + (p.load - mx) ** 2, 0);
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, lo: Math.min(...loads), hi: Math.max(...loads) };
}

export interface SpeedTrend {
  recent: SpeedPoint[];
  earlier: SpeedPoint[];
  /** Lines through each period's singles, near-max grinds left out. */
  recentFit: SpeedFit | null;
  earlierFit: SpeedFit | null;
  /** A weight both periods lifted (short of a max), or null when they share none. */
  at: number | null;
  /** The middle rep time at `at` in each period. */
  recentAt: number | null;
  earlierAt: number | null;
  /** recentAt − earlierAt in seconds: below zero is faster now. */
  diff: number | null;
}

const median = (xs: readonly number[]) => {
  const v = [...xs].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? (v[m] ?? 0) : ((v[m - 1] ?? 0) + (v[m] ?? 0)) / 2;
};

/**
 * Singles of the last `weeks` weeks against the ones before (pass points already narrowed to a
 * range and, for squat, one kind of sleeves), compared at a weight both periods actually lifted:
 * the middle rep time there in each. Near-max grinds stay out of the comparison and the lines,
 * since rep time shoots up close to a max. It compares speed with the athlete's own earlier reps;
 * it never predicts a max.
 */
export function speedTrend(points: readonly SpeedPoint[], today: string, weeks = 8): SpeedTrend {
  const cut = addDays(today, -weeks * 7);
  const recent = points.filter((p) => p.date > cut);
  const earlier = points.filter((p) => p.date <= cut);
  const sub = (list: SpeedPoint[]) => list.filter((p) => !p.max);
  const recentFit = fitSpeed(sub(recent));
  const earlierFit = fitSpeed(sub(earlier));
  const byLoad = (list: SpeedPoint[]) => {
    const m = new Map<number, number[]>();
    for (const p of sub(list)) m.set(p.load, [...(m.get(p.load) ?? []), p.repTime]);
    return m;
  };
  const r = byLoad(recent);
  const e = byLoad(earlier);
  // The shared weight with the most timed singles in both periods together (then the heaviest).
  const at =
    [...r.keys()]
      .filter((load) => e.has(load))
      .sort(
        (a, b) =>
          (r.get(b)?.length ?? 0) +
            (e.get(b)?.length ?? 0) -
            ((r.get(a)?.length ?? 0) + (e.get(a)?.length ?? 0)) || b - a,
      )[0] ?? null;
  if (at === null) {
    return {
      recent,
      earlier,
      recentFit,
      earlierFit,
      at,
      recentAt: null,
      earlierAt: null,
      diff: null,
    };
  }
  const round2 = (n: number) => Math.round(n * 1000) / 1000;
  const recentAt = round2(median(r.get(at) ?? []));
  const earlierAt = round2(median(e.get(at) ?? []));
  return {
    recent,
    earlier,
    recentFit,
    earlierFit,
    at,
    recentAt,
    earlierAt,
    diff: Math.round((recentAt - earlierAt) * 1000) / 1000,
  };
}

export interface Slowdown {
  date: string;
  load: number;
  reps: number;
  first: number;
  last: number;
  diff: number;
}

/** Per session and load × reps (not singles): first timed set against the last. Newest first. */
export function slowdowns(
  sessions: readonly Session[],
  exercises: Exercises,
  lift: Lift,
  unit: Unit,
): Slowdown[] {
  const out: Slowdown[] = [];
  for (const s of sessions) {
    const groups = new Map<string, { load: number; reps: number; times: number[] }>();
    for (const e of s.entries) {
      const ex = exercises.get(e.exerciseId);
      if (ex?.role !== 'competition' || ex.lift !== lift) continue;
      for (const set of e.sets) {
        if (set.reps < 2 || !set.made || !set.load || set.repTime === undefined) continue;
        const load = inUnit(set.load, unit);
        const key = `${String(load)}x${String(set.reps)}`;
        const g = groups.get(key) ?? { load, reps: set.reps, times: [] };
        g.times.push(set.repTime);
        groups.set(key, g);
      }
    }
    for (const g of groups.values()) {
      const first = g.times[0];
      const last = g.times[g.times.length - 1];
      if (g.times.length < 2 || first === undefined || last === undefined) continue;
      out.push({
        date: s.date,
        load: g.load,
        reps: g.reps,
        first,
        last,
        diff: round3(last - first),
      });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export interface CoverageWeek {
  week: string;
  main: number;
  mainRpe: number;
  mainTime: number;
  iso: number;
  isoRpe: number;
}

/** Per week: working sets on the main lifts with an RPE and a rep time; isolation with an RPE. */
export function coverage(
  sessions: readonly Session[],
  exercises: Exercises,
  from: string,
  to: string,
): CoverageWeek[] {
  return weeksBetween(from, to).map((week) => {
    const end = addDays(week, 6);
    const c: CoverageWeek = { week, main: 0, mainRpe: 0, mainTime: 0, iso: 0, isoRpe: 0 };
    for (const s of sessions) {
      if (s.date < week || s.date > end) continue;
      for (const e of s.entries) {
        const main = exercises.get(e.exerciseId)?.lift !== undefined;
        for (const set of e.sets.filter(isWorkingSet)) {
          if (main) {
            c.main += 1;
            if (set.rpe !== undefined) c.mainRpe += 1;
            if (set.repTime !== undefined) c.mainTime += 1;
          } else {
            c.iso += 1;
            if (set.rpe !== undefined) c.isoRpe += 1;
          }
        }
      }
    }
    return c;
  });
}

export interface WeightPoint {
  date: string;
  value: number;
}

/**
 * Daily bodyweight, its 7-day average (the days logged in the 7 days ending each date), and the
 * weekly rate: the latest average against the one 3 weeks earlier, divided by 3. Null when either
 * average has fewer than 3 days behind it.
 */
export function bodyweightTrend(
  days: readonly DayLog[],
  unit: Unit,
): { points: WeightPoint[]; avg7: WeightPoint[]; ratePerWeek: number | null } {
  const points = days
    .flatMap((d) =>
      d.bodyweight ? [{ date: d.date, value: round1(fromKg(toKg(d.bodyweight), unit)) }] : [],
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const windowAt = (date: string) =>
    points.filter((p) => p.date <= date && p.date > addDays(date, -7));
  const avg = (list: WeightPoint[]) => list.reduce((n, p) => n + p.value, 0) / list.length;
  const avg7 = points.map((p) => ({ date: p.date, value: round1(avg(windowAt(p.date))) }));
  const last = points[points.length - 1];
  let ratePerWeek: number | null = null;
  if (last) {
    const now = windowAt(last.date);
    const then = windowAt(addDays(last.date, -21));
    if (now.length >= 3 && then.length >= 3) ratePerWeek = round1((avg(now) - avg(then)) / 3);
  }
  return { points, avg7, ratePerWeek };
}

/** Each test with the bodyweight that day, or the nearest within 3 days (earlier on a tie). */
export function relativeStrength(
  tests: readonly TestPoint[],
  points: readonly WeightPoint[],
): { date: string; value: number; kind: TestPoint['kind']; bodyweight: number; ratio: number }[] {
  return tests.flatMap((t) => {
    let best: WeightPoint | null = null;
    let bestGap = Infinity;
    for (const p of points) {
      const gap =
        Math.abs(Date.parse(`${p.date}T12:00:00Z`) - Date.parse(`${t.date}T12:00:00Z`)) /
        86_400_000;
      if (gap <= 3 && (gap < bestGap || (gap === bestGap && best && p.date < best.date))) {
        best = p;
        bestGap = gap;
      }
    }
    if (!best) return [];
    return [
      {
        date: t.date,
        value: t.value,
        kind: t.kind,
        bodyweight: best.value,
        ratio: Math.round((t.value / best.value) * 100) / 100,
      },
    ];
  });
}

/** Working sets per muscle in each week of [from, to], muscles with the most sets first. */
export function weeklyMuscles(
  sessions: readonly Session[],
  exercises: Exercises,
  from: string,
  to: string,
): { weeks: string[]; rows: { muscle: Muscle; values: number[] }[] } {
  const weeks = weeksBetween(from, to);
  const per = weeks.map((w) => volume(sessions, exercises, w, addDays(w, 6)).muscles);
  const muscles = new Set(per.flatMap((m) => Object.keys(m) as Muscle[]));
  const rows = [...muscles]
    .map((muscle) => ({ muscle, values: per.map((m) => m[muscle] ?? 0) }))
    .sort(
      (a, b) =>
        b.values.reduce((n, v) => n + v, 0) - a.values.reduce((n, v) => n + v, 0) ||
        a.muscle.localeCompare(b.muscle),
    );
  return { weeks, rows };
}

export interface BlockCard {
  blockId: string;
  name: string;
  startDate: string;
  /** The last dated day, or the start plus the planned weeks. */
  endDate: string;
  best: BlockBest['best'];
  /** Best per lift minus the block before's, or null where either is missing. */
  change: Record<Lift, number | null>;
  /** Working sets per week on the main lifts (variations included), over the block's weeks. */
  mainSetsPerWeek: number;
  /** Planned days dated up to today, and how many of them were logged. */
  plannedDays: number;
  loggedDays: number;
  /** Planned days skipped on purpose (and not logged after all). */
  skippedDays: number;
}

/** One card per block with sessions, newest first. */
export function blockCards(
  blocks: readonly Rec<Block>[],
  sessions: readonly Session[],
  exercises: Exercises,
  unit: Unit,
  amrap: ReadonlySet<string>,
  today: string,
): BlockCard[] {
  const bests = blockBests(blocks, sessions, exercises, unit, amrap);
  return bests.map((b, i) => {
    const block = blocks.find((x) => x.id === b.blockId)?.data;
    const end = block ? addDays(blockEnd(block), -1) : b.startDate;
    const linked = sessions.filter(
      (s) =>
        s.planned?.blockId === b.blockId ||
        (s.planned === undefined && s.date >= b.startDate && s.date <= end),
    );
    const v = volume(linked, exercises, b.startDate, end);
    // Weeks so far for a block still running, so its sets a week aren't understated.
    const until = today < end ? today : end;
    const elapsed = Math.ceil(
      (Date.parse(`${until}T12:00:00Z`) - Date.parse(`${b.startDate}T12:00:00Z`)) /
        (7 * 86_400_000) +
        1 / 7,
    );
    const weeks = Math.max(1, Math.min(block?.weeks ?? 1, elapsed));
    const due = (block?.days ?? []).filter((d) => d.date !== undefined && d.date <= today);
    const logged = due.filter((d) =>
      sessions.some(
        (s) =>
          s.planned?.blockId === b.blockId && s.planned.week === d.week && s.planned.day === d.day,
      ),
    );
    const before = bests[i + 1];
    const change = Object.fromEntries(
      LIFTS.map((l) => {
        const now = b.best[l];
        const then = before?.best[l];
        return [l, now && then ? round1(now.value - then.value) : null];
      }),
    ) as Record<Lift, number | null>;
    return {
      blockId: b.blockId,
      name: b.name,
      startDate: b.startDate,
      endDate: end,
      best: b.best,
      change,
      mainSetsPerWeek: round1(
        (v.lifts.squat.sets + v.lifts.bench.sets + v.lifts.deadlift.sets) / weeks,
      ),
      plannedDays: due.length,
      loggedDays: logged.length,
      skippedDays: due.filter((d) => d.skipped && !logged.includes(d)).length,
    };
  });
}
