/**
 * The app's own health, shown on More and (when it needs attention) on Today: when the last
 * encrypted backup was downloaded and recent server problems.
 */
import { z } from 'zod';
import { TIME_ZONE } from './config.js';

/** Today nudges once the last backup is this many days old (or there's none). */
export const BACKUP_NUDGE_DAYS = 7;

export const appStatusSchema = z.object({
  lastBackupAt: z.iso.datetime().nullable(),
  problems: z.array(
    z.object({ route: z.string(), method: z.string(), error: z.string(), at: z.iso.datetime() }),
  ),
});
export type AppStatus = z.infer<typeof appStatusSchema>;

export const EMPTY_STATUS: AppStatus = { lastBackupAt: null, problems: [] };

/** Whole days since the last backup (null: none yet), and whether Today should nudge. */
export function backupAge(
  lastBackupAt: string | null,
  now: Date,
): { days: number | null; due: boolean } {
  if (!lastBackupAt) return { days: null, due: true };
  const days = Math.max(0, Math.floor((now.getTime() - Date.parse(lastBackupAt)) / 86_400_000));
  return { days, due: days >= BACKUP_NUDGE_DAYS };
}

/** "today", "yesterday" or "9 days ago". */
export function daysAgo(days: number): string {
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${String(days)} days ago`;
}

const WHEN = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** "Nov 26, 2:04 PM" in the coach's time zone. */
export function formatWhen(iso: string): string {
  return WHEN.format(new Date(iso));
}
