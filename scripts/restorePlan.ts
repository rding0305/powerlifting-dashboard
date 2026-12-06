/** The testable parts of `npm run restore`: arguments, key versions and the summary wording. */
import type { Counts } from '../api/_lib/backup.js';
import type { RawRecord } from '../api/_lib/store.js';

export interface RestoreArgs {
  file: string;
  /** Verify the file and keys only; write nothing. */
  checkOnly: boolean;
}

export const USAGE =
  'Usage: npm run restore:check <backup file> (check only), or npm run restore <backup file>';

export function parseRestoreArgs(argv: readonly string[]): RestoreArgs | { error: string } {
  const files = argv.filter((a) => !a.startsWith('--'));
  const flags = argv.filter((a) => a.startsWith('--'));
  const unknown = flags.find((f) => f !== '--check');
  if (unknown) return { error: `Unknown option ${unknown}. ${USAGE}` };
  if (files.length !== 1 || !files[0]) return { error: USAGE };
  return { file: files[0], checkOnly: flags.includes('--check') };
}

/** Data key versions the records were sealed with, lowest first. */
export function keyVersions(records: readonly RawRecord[]): number[] {
  return [...new Set(records.map((r) => r.k))].sort((a, b) => a - b);
}

const NAMES: Record<keyof Counts, [string, string]> = {
  settings: ['settings record', 'settings records'],
  athlete: ['athlete', 'athletes'],
  exercise: ['exercise', 'exercises'],
  block: ['block', 'blocks'],
  meet: ['meet', 'meets'],
  note: ['athlete note', 'athlete notes'],
  idea: ['parked idea', 'parked ideas'],
  target: ['set of targets', 'sets of targets'],
  session: ['session', 'sessions'],
  day: ['daily log', 'daily logs'],
  report: ['report', 'reports'],
  push: ['phone signed up for reminders', 'phones signed up for reminders'],
};

/** "3 athletes, 40 exercises, 212 sessions, …", skipping kinds with none. */
export function describeCounts(counts: Counts): string {
  const parts = (Object.entries(NAMES) as [keyof Counts, [string, string]][])
    .filter(([kind]) => counts[kind] > 0)
    .map(([kind, [one, many]]) => `${String(counts[kind])} ${counts[kind] === 1 ? one : many}`);
  return parts.length > 0 ? parts.join(', ') : 'no records';
}
