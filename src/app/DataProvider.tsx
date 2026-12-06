/**
 * Loads the app's data once after sign-in (base records, plus sessions and daily logs for the
 * last two years), reloads after every write, and reloads when the app comes back into view, so a
 * tab left open sees what was saved on another device. Three people's training is small enough
 * that a full reload keeps every tab consistent without a client-side cache to keep in sync.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { addMonths, monthOf, todayIn } from '../lib/dates';
import {
  athleteSchema,
  blockSchema,
  dayLogSchema,
  exerciseSchema,
  ideaSchema,
  meetSchema,
  noteSchema,
  sessionSchema,
  targetSchema,
} from '../lib/schemas';
import { appStatusSchema, EMPTY_STATUS } from '../lib/status';
import { api, ApiError } from './api';
import { COLLECTION, withSaved } from './withSaved';
import {
  DataContext,
  type AppData,
  type DayValues,
  type DeletableKind,
  type SavableKind,
} from './dataContext';

/** Months of sessions and daily logs loaded (the server allows up to 60). */
export const HISTORY_MONTHS = 60;

/** Coming back to the app reloads its data if the last load is older than this. */
export const REFRESH_AFTER_MS = 30_000;

const rec = <T extends z.ZodType>(schema: T) => z.array(z.object({ id: z.string(), data: schema }));

const baseSchema = z.object({
  athletes: rec(athleteSchema),
  exercises: rec(exerciseSchema),
  blocks: rec(blockSchema),
  meets: rec(meetSchema),
  notes: rec(noteSchema),
  ideas: rec(ideaSchema).default([]),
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
  // Loads can overlap (a refresh on return, the reload after a save). Each takes a number when it
  // starts, and data from a load that started before the data on screen is dropped.
  const started = useRef(0);
  const shown = useRef(0);
  const loadedAt = useRef(0);
  const show = useCallback((ticket: number, next: AppData) => {
    if (ticket < shown.current) return;
    shown.current = ticket;
    loadedAt.current = Date.now();
    latest.current = next;
    setData(next);
  }, []);

  const reload = useCallback(async () => {
    const ticket = ++started.current;
    try {
      show(ticket, await loadAll());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your data.');
    } finally {
      setLoading(false);
    }
  }, [show]);

  // First load: state is set only in the promise callbacks, never synchronously in the effect.
  useEffect(() => {
    let current = true;
    const ticket = ++started.current;
    loadAll().then(
      (loaded) => {
        if (!current) return;
        show(ticket, loaded);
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
  }, [show]);

  // Back in view (another tab, another app, the phone unlocked): load again quietly. A failed
  // refresh keeps what's on screen; the next return or save tries again.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'hidden' || latest.current === null) return;
      if (Date.now() - loadedAt.current < REFRESH_AFTER_MS) return;
      loadedAt.current = Date.now();
      const ticket = ++started.current;
      loadAll().then(
        (loaded) => {
          show(ticket, loaded);
        },
        () => undefined,
      );
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [show]);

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
          show(++started.current, withSaved(latest.current, kind, reply.id, record));
        }
        await reload();
        return reply.id;
      } catch (e) {
        // Changed elsewhere since it was loaded: load the latest so the next try works from it.
        if (e instanceof ApiError && e.status === 409) await reload();
        throw e;
      }
    },
    [reload, show],
  );

  const remove = useCallback(
    async (kind: DeletableKind, id: string) => {
      await api('/api/edit/delete', { body: { kind, id } });
      await reload();
    },
    [reload],
  );

  const mergeExercise = useCallback(
    async (from: string, into: string) => {
      const moved = await api('/api/edit/merge-exercise', {
        body: { from, into },
        schema: z.object({ sessions: z.number(), blocks: z.number() }),
      });
      await reload();
      return moved;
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
    () => ({ data, loading, error, reload, save, remove, mergeExercise, saveDay }),
    [data, loading, error, reload, save, remove, mergeExercise, saveDay],
  );
  return <DataContext value={value}>{children}</DataContext>;
}
