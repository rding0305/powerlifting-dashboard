/**
 * Per person per day scoring for Progress → Habits and the Board, over the loaded records.
 * Planned days count from any block, finished ones too, so history keeps its planned sessions.
 */
import { addDays } from './days.js';
import {
  datesBetween,
  habitStatuses,
  healthyPoints,
  loggingPoints,
  rank,
  targetOn,
  type HabitKey,
  type HabitStatus,
  type LoggingBreakdown,
} from './points.js';
import type { Block, DayLog, Session, Target } from './schemas.js';

export interface Rec<T> {
  id: string;
  data: T;
}

export interface ScoreInput {
  days: readonly Rec<DayLog>[];
  sessions: readonly Rec<Session>[];
  targets: readonly Rec<Target>[];
  blocks: readonly Rec<Block>[];
  /** When given, a planned session still in its window (its day or the day after) isn't judged. */
  today?: string;
}

export interface Scorer {
  /** Everything about one person's day. */
  day: (athleteId: string, date: string) => DayScore;
  /** The earliest date with a daily log or session, or null with none. */
  firstDate: string | null;
}

export interface DayScore {
  statuses: Record<HabitKey, HabitStatus>;
  logging: LoggingBreakdown;
  healthy: { byHabit: Partial<Record<HabitKey, number>>; total: number };
}

const key = (athleteId: string, date: string) => `${athleteId}|${date}`;

/** Index the records once, then score any person's day cheaply. */
export function scorer(input: ScoreInput): Scorer {
  const days = new Map(input.days.map((d) => [key(d.data.athleteId, d.data.date), d.data]));
  const sessionsOn = new Map<string, Session[]>();
  for (const s of input.sessions) {
    const k = key(s.data.athleteId, s.data.date);
    sessionsOn.set(k, [...(sessionsOn.get(k) ?? []), s.data]);
  }
  const targets = new Map<string, Target[]>();
  for (const t of input.targets) {
    targets.set(t.data.athleteId, [...(targets.get(t.data.athleteId) ?? []), t.data]);
  }
  const plannedDays = new Map<
    string,
    { blockId: string; week: number; day: number; skipped: boolean }
  >();
  // Active blocks win a date shared with a finished or draft one.
  const order = { active: 0, draft: 1, done: 2 } as const;
  for (const b of [...input.blocks].sort((x, y) => order[y.data.status] - order[x.data.status])) {
    for (const d of b.data.days) {
      if (d.date) {
        plannedDays.set(key(b.data.athleteId, d.date), {
          blockId: b.id,
          week: d.week,
          day: d.day,
          skipped: d.skipped !== undefined,
        });
      }
    }
  }
  const dates = [...input.days.map((d) => d.data.date), ...input.sessions.map((s) => s.data.date)];

  return {
    firstDate: dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null,
    day(athleteId, date) {
      const log = days.get(key(athleteId, date)) ?? null;
      const target = targetOn(targets.get(athleteId) ?? [], date);
      const planned = plannedDays.get(key(athleteId, date));
      let doneSession: Session | null = null;
      if (planned) {
        for (const d of [date, addDays(date, -1), addDays(date, 1)]) {
          const found = (sessionsOn.get(key(athleteId, d)) ?? []).find(
            (s) =>
              s.planned?.blockId === planned.blockId &&
              s.planned.week === planned.week &&
              s.planned.day === planned.day,
          );
          if (found) {
            doneSession = found;
            break;
          }
        }
      }
      // A day skipped on purpose isn't scored either way, unless it was done after all.
      const open = input.today !== undefined && addDays(date, 1) >= input.today;
      const plannedToday =
        planned !== undefined && (doneSession !== null || (!planned.skipped && !open));
      return {
        statuses: habitStatuses(log, target, { plannedToday, plannedDone: doneSession !== null }),
        logging: loggingPoints(log, sessionsOn.get(key(athleteId, date)) ?? []),
        healthy: healthyPoints(log, target, { plannedToday, doneSession }),
      };
    },
  };
}

export type BoardKind = 'logging' | 'healthy';

export interface BoardRow {
  athleteId: string;
  points: number;
  rank: number;
  /** Points by source, largest first, zeros left out. */
  breakdown: [string, number][];
}

const LOGGING_LABEL: Record<Exclude<keyof LoggingBreakdown, 'total'>, string> = {
  bodyweight: 'Bodyweight',
  nutrition: 'Calories and macros',
  steps: 'Steps',
  inclineWalk: 'Incline walk',
  sleep: 'Sleep',
  session: 'Sessions',
  setDetail: 'RPE or rep time on every set',
};

export const HABIT_LABEL: Record<HabitKey, string> = {
  calories: 'Calories',
  protein: 'Protein',
  carbs: 'Carbs',
  fat: 'Fat',
  steps: 'Steps',
  inclineWalk: 'Incline walk',
  sleep: 'Sleep',
  plannedSession: 'Planned session',
};

/**
 * Standings over [from, to]. Logging breakdowns are before the daily cap, so the total line is
 * the capped sum and an over-cap day shows as "Over the daily cap" (negative).
 */
export function standings(
  s: Scorer,
  athleteIds: readonly string[],
  kind: BoardKind,
  from: string,
  to: string,
): BoardRow[] {
  const dates = from <= to ? datesBetween(from, to) : [];
  const totals = new Map<string, number>();
  const parts = new Map<string, Map<string, number>>();
  for (const id of athleteIds) {
    const byLabel = new Map<string, number>();
    const add = (label: string, n: number) => {
      if (n !== 0) byLabel.set(label, (byLabel.get(label) ?? 0) + n);
    };
    let total = 0;
    for (const date of dates) {
      const score = s.day(id, date);
      if (kind === 'logging') {
        const { total: dayTotal, ...b } = score.logging;
        let raw = 0;
        for (const [k, n] of Object.entries(b) as [keyof typeof LOGGING_LABEL, number][]) {
          add(LOGGING_LABEL[k], n);
          raw += n;
        }
        add('Over the daily cap', dayTotal - raw);
        total += dayTotal;
      } else {
        for (const [k, n] of Object.entries(score.healthy.byHabit) as [HabitKey, number][]) {
          add(HABIT_LABEL[k], n);
        }
        total += score.healthy.total;
      }
    }
    totals.set(id, total);
    parts.set(id, byLabel);
  }
  return rank(totals).map((r) => ({
    ...r,
    breakdown: [...(parts.get(r.athleteId) ?? new Map<string, number>()).entries()].sort(
      (a, b) => b[1] - a[1],
    ),
  }));
}
