/**
 * The morning workout reminder (spec part 7): what one person's notification says today, or
 * nothing on a rest day, a skipped day or a day already logged.
 */
import type { Unit } from './commonSchemas.js';
import type { Block, Exercise, Session } from './schemas.js';
import { loggedFor, plannedOn, prescriptionText, type Rec } from './today.js';

export interface Reminder {
  title: string;
  body: string;
  /** Where tapping the notification opens. */
  url: string;
}

export function reminderFor(
  blocks: readonly Rec<Block>[],
  sessions: readonly Rec<Session>[],
  exercises: ReadonlyMap<string, Exercise>,
  athleteId: string,
  date: string,
  unit: Unit,
): Reminder | null {
  const ref = plannedOn(blocks, athleteId, date);
  if (!ref || ref.day.skipped || ref.day.items.length === 0) return null;
  // Already done: logged against this day, or any session logged today.
  if (loggedFor(sessions, ref)) return null;
  if (sessions.some((s) => s.data.athleteId === athleteId && s.data.date === date)) return null;
  const [first, ...rest] = ref.day.items;
  if (!first) return null;
  const name = exercises.get(first.exerciseId)?.name ?? 'Your first exercise';
  const more = rest.length ? `, then ${String(rest.length)} more` : '';
  return {
    title: `Workout today: ${ref.block.name}, week ${String(ref.day.week)} day ${String(ref.day.day)}`,
    body: `${name} ${prescriptionText(first, unit)}${more}.`,
    url: '/today',
  };
}
