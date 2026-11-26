/**
 * The one app settings record (the session epoch) and the backup-status record. Both live under
 * the `settings` kind with fixed ids.
 */
import { z } from 'zod';
import type { RecordStore } from './store.js';

/** Fixed record id: there is exactly one settings record. */
export const SETTINGS_ID = 'settings';

export const settingsRecordSchema = z.object({
  sessionEpoch: z.number().int().nonnegative(),
});
export type SettingsRecord = z.infer<typeof settingsRecordSchema>;

export interface Settings {
  sessionEpoch: number;
}

export async function readSettings(store: RecordStore): Promise<Settings> {
  const saved = await store.get('settings', SETTINGS_ID, settingsRecordSchema);
  return { sessionEpoch: saved?.sessionEpoch ?? 0 };
}

export async function writeSettings(store: RecordStore, settings: Settings): Promise<void> {
  await store.put('settings', { id: SETTINGS_ID, data: settingsRecordSchema.parse(settings) });
}

/** End every session by moving the epoch forward. Returns the new epoch. */
export async function bumpSessionEpoch(store: RecordStore): Promise<number> {
  const settings = await readSettings(store);
  const sessionEpoch = settings.sessionEpoch + 1;
  await writeSettings(store, { ...settings, sessionEpoch });
  return sessionEpoch;
}

/**
 * When the last encrypted backup finished downloading, for the 30-day reminder. Its own record
 * (not a field on the settings record) so recording a backup never rewrites the session epoch: a
 * read-modify-write racing "Sign out on every device" could otherwise undo it.
 */
export const BACKUP_STATUS_ID = 'backup-status';
export const backupStatusRecordSchema = z.strictObject({ lastBackupAt: z.iso.datetime() });

export async function readLastBackupAt(store: RecordStore): Promise<string | null> {
  const saved = await store.get('settings', BACKUP_STATUS_ID, backupStatusRecordSchema);
  return saved?.lastBackupAt ?? null;
}

export async function recordBackup(store: RecordStore, at: Date): Promise<void> {
  await store.put('settings', { id: BACKUP_STATUS_ID, data: { lastBackupAt: at.toISOString() } });
}
