/**
 * Loads the app's data once after sign-in (base records, plus sessions and daily logs for the
 * last two years) and reloads after every write. Three people's training is small enough that a
 * full reload keeps every tab consistent without a client-side cache to keep in sync.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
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
import { api } from './api';
import {
  DataContext,
  type AppData,
  type DayValues,
  type DeletableKind,
  type SavableKind,
} from './dataContext';

/** Months of sessions and daily logs loaded (the server allows up to 60). */
export const HISTORY_MONTHS = 24;

const rec = <T extends z.ZodType>(schema: T) => z.array(z.object({ id: z.string(), data: schema }));

const baseSchema = z.object({
  athletes: rec(athleteSchema),
  exercises: rec(exerciseSchema),
  blocks: rec(blockSchema),
  meets: rec(meetSchema),
  notes: rec(noteSchema),
  targets: rec(targetSchema),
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
  return { ...base, sessions: sessions.records, days: days.records };
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setData(await loadAll());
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
      const reply = await api('/api/edit/save', {
        body: { kind, ...(id ? { id } : {}), data: record },
        schema: z.object({ id: z.string() }),
      });
      await reload();
      return reply.id;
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
