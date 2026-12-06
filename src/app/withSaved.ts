/** How a save shows on screen before the reload after it. */
import type { AppData, SavableKind } from './dataContext';

/** Where each savable kind lives in the loaded data. */
export const COLLECTION: Record<SavableKind, Exclude<keyof AppData, 'status' | 'days' | 'push'>> = {
  athlete: 'athletes',
  exercise: 'exercises',
  block: 'blocks',
  meet: 'meets',
  note: 'notes',
  idea: 'ideas',
  target: 'targets',
  session: 'sessions',
};

/** Kinds the server gives a `createdAt` on save. */
const STAMPED = new Set<SavableKind>(['session', 'note', 'idea']);

interface AnyRec {
  id: string;
  data: unknown;
}

/**
 * The data with a record the server just accepted put in (or replaced), so the screens show the
 * save even if the reload after it fails. A new session or note gets a local `createdAt` until
 * reloaded, as the server stamps one; an edited one keeps its own.
 */
export function withSaved(d: AppData, kind: SavableKind, id: string, record: object): AppData {
  const key = COLLECTION[kind];
  const list = d[key] as AnyRec[];
  const old = list.find((r) => r.id === id)?.data;
  const data =
    STAMPED.has(kind) && !('createdAt' in record)
      ? {
          createdAt:
            (old as { createdAt?: string } | undefined)?.createdAt ?? new Date().toISOString(),
          ...record,
        }
      : record;
  const next =
    old === undefined ? [...list, { id, data }] : list.map((r) => (r.id === id ? { id, data } : r));
  return { ...d, [key]: next };
}
