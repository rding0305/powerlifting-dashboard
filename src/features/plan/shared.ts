/** Shared bits of the Plan screens (kept apart from components for fast refresh). */
import type { Rec } from '../../app/dataContext';
import { formatDay } from '../../lib/dates';
import type { Block, PlannedDay, Session } from '../../lib/schemas';
import { lastLogged, setsText } from '../../lib/today';

export const field =
  'mt-1 block min-h-11 w-full rounded-md border border-iron-2 bg-surface px-3 text-body text-iron';

export const TYPE_LABEL: Record<Block['type'], string> = {
  hypertrophy: 'Hypertrophy',
  strength: 'Strength',
  peaking: 'Peaking',
  deload: 'Deload',
  pivot: 'Pivot',
  'max-test': 'Max test',
};

export const STATUS_LABEL: Record<Block['status'], string> = {
  active: 'Running',
  draft: 'Draft',
  done: 'Done',
};

export const newId = () => crypto.randomUUID();

/**
 * For planning a day: what was last logged of an exercise before it, as text ("Last logged,
 * week 2 day 1: 30 × 12 × 2"), or null when there is nothing.
 */
export function lastLoggedText(
  sessions: readonly Rec<Session>[],
  block: { id: string; athleteId: string; startDate: string },
  day: Pick<PlannedDay, 'week' | 'day' | 'date'>,
  unit: 'lb' | 'kg',
): (exerciseId: string) => string | null {
  return (exerciseId) => {
    const l = lastLogged(sessions, block, exerciseId, {
      week: day.week,
      day: day.day,
      date: day.date,
    });
    if (!l) return null;
    const when =
      l.week !== null ? `week ${String(l.week)} day ${String(l.day)}` : formatDay(l.date);
    return `Last logged, ${when}: ${setsText(l.sets, unit)}`;
  };
}
