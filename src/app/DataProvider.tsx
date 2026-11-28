/**
 * Loads the app's data once after sign-in (base records, plus sessions and daily logs for the
 * last two years) and reloads after every write. Three people's training is small enough that a
 * full reload keeps every tab consistent without a client-side cache to keep in sync.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { addMonths, monthOf, todayIn } from '../lib/dates';
import {
  athleteSchema,
  blockSchema,
  dayLogSchema,
  exerciseSchema,
  meetSchema,
  noteSchema,
  sessionSchema,
  targetSchema,
} from '../lib/schemas';
import { appStatusSchema, EMPTY_STATUS } from '../lib/status';
import { api, ApiError } from './api';
import {
  DataContext,
  type AppData,
  type DayValues,
  type DeletableKind,
  type SavableKind,
} from './dataContext';

/** Where each savable kind lives in the loaded data. */
const COLLECTION: Record<SavableKind, Exclude<keyof AppData, 'status' | 'days' | 'push'>> = {
  athlete: 'athletes',
  exercise: 'exercises',
  block: 'blocks',
  meet: 'meets',
  note: 'notes',
  target: 'targets',
  session: 'sessions',
};

interface AnyRec {
  id: string;
  data: unknown;
}

/**
 * The data with a record the server just accepted put in (or replaced), so the screens show the
 * save even if the reload after it fails. A new session gets a local `createdAt` until reloaded;
 * an edited one keeps its own.
 */
function withSaved(d: AppData, kind: SavableKind, id: string, record: object): AppData {
  const key = COLLECTION[kind];
  const list = d[key] as AnyRec[];
  const old = list.find((r) => r.id === id)?.data;
  const data =
    kind === 'session' && !('createdAt' in record)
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

/** Months of sessions and daily logs loaded (the server allows up to 60). */
export const HISTORY_MONTHS = 60;

const rec = <T extends z.ZodType>(schema: T) => z.array(z.object({ id: z.string(), data: schema }));

const baseSchema = z.object({
  athletes: rec(athleteSchema),
  exercises: rec(exerciseSchema),
  blocks: rec(blockSchema),
  meets: rec(meetSchema),
  notes: rec(noteSchema),
  targets: rec(targetSchema),
  status: appStatusSchema.optional(),
  /** The key phones sign up for reminders with; null or absent when not set up. */
  push: z.object({ publicKey: z.string() }).nullable().optional(),
});

async function loadAll(): Promise<AppData> {
  const to = monthOf(todayIn(new Date()));
  const from = addMonths(to, -(HISTORY_MONTHS - 1));
  const [base, sessions, days] = await Promise.all([
    api('/api/data/base', { schema: baseSchema }),
    api(`/api/data/sessions?from=${from}&to=${to}`, {
      schema: z.object({ records: rec(sessionSchema) }),
    }),
    api(`/api/data/days?from=${from}&to=${to}`, {
      schema: z.object({ records: rec(dayLogSchema) }),
    }),
  ]);
  return {
    ...base,
    status: base.status ?? EMPTY_STATUS,
    push: base.push ?? null,
    sessions: sessions.records,
    days: days.records,
  };
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The latest loaded data, for the version a save expects. Set where the data is set, so a save
  // made right after another sees the reloaded version before React re-renders.
  const latest = useRef<AppData | null>(null);

  const reload = useCallback(async () => {
    try {
      const loaded = await loadAll();
      latest.current = loaded;
      setData(loaded);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your data.');
    } finally {
      setLoading(false);
    }
  }, []);

  // First load: state is set only in the promise callbacks, never synchronously in the effect.
  useEffect(() => {
    let current = true;
    loadAll().then(
      (loaded) => {
        if (!current) return;
        latest.current = loaded;
        setData(loaded);
        setLoading(false);
      },
      (e: unknown) => {
        if (!current) return;
        setError(e instanceof Error ? e.message : 'Could not load your data.');
        setLoading(false);
      },
    );
    return () => {
      current = false;
    };
  }, []);

  const save = useCallback(
    async (kind: SavableKind, id: string | undefined, record: object) => {
      const loaded = id
        ? latest.current?.[COLLECTION[kind]].find((r) => r.id === id)?.data
        : undefined;
      try {
        const reply = await api('/api/edit/save', {
          body: {
            kind,
            ...(id ? { id } : {}),
            data: record,
            ...(loaded ? { expected: loaded } : {}),
          },
          schema: z.object({ id: z.string() }),
        });
        // Show the save now: the reload below can fail on a weak signal, and a screen still
        // showing the old data would offer to start the saved session over.
        if (latest.current) {
          const next = withSaved(latest.current, kind, reply.id, record);
          latest.current = next;
          setData(next);
        }
        await reload();
        return reply.id;
      } catch (e) {
        // Changed elsewhere since it was loaded: load the latest so the next try works from it.
        if (e instanceof ApiError && e.status === 409) await reload();
        throw e;
      }
    },
    [reload],
  );

  const remove = useCallback(
    async (kind: DeletableKind, id: string) => {
      await api('/api/edit/delete', { body: { kind, id } });
      await reload();
    },
    [reload],
  );

  const saveDay = useCallback(
    async (athleteId: string, date: string, values: DayValues) => {
      await api('/api/edit/day', { body: { athleteId, date, values } });
      await reload();
    },
    [reload],
  );

  const value = useMemo(
    () => ({ data, loading, error, reload, save, remove, saveDay }),
    [data, loading, error, reload, save, remove, saveDay],
  );
  return <DataContext value={value}>{children}</DataContext>;
}
