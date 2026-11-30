/**
 * Logging a session. Starts from the plan (or a saved session to edit), keeps the draft on this
 * phone until Save succeeds, and keeps the screen awake. The set being done gets the big load
 * readout and the plate strip; done sets collapse to one line.
 *
 * URL: /log?date=…&block=…&week=…&day=… (planned), /log?date=… (unplanned), /log?session=… (edit).
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../../app/api';
import { useAthlete } from '../../app/athleteContext';
import { useAppData, useData } from '../../app/dataContext';
import { NumberInput } from '../../app/NumberInput';
import { Segmented } from '../../app/Segmented';
import { Button, Page, Problem } from '../../app/ui';
import { addDays } from '../../lib/days';
import { formatDay, isIsoDate, todayIn } from '../../lib/dates';
import {
  draftFromPlan,
  draftFromSession,
  draftStorageKey,
  newEntry,
  nextSet,
  swapEntry,
  toSession,
  withPlan,
  withUnit,
  type Draft,
  type DraftEntry,
  type DraftSet,
} from '../../lib/logDraft';
import { platesPerSide, type Plate } from '../../lib/plates';
import { sessionSchema, type Exercise, type Gear } from '../../lib/schemas';
import { lastTime, prescriptionText, setsText, type PlannedRef } from '../../lib/today';

const field =
  'block min-h-11 w-full rounded-md border border-iron-2 bg-surface px-3 text-body text-iron tabular';
const RPE_CHOICES = Array.from({ length: 21 }, (_, i) => i / 2);
const UNITS = [
  ['lb', 'lb'],
  ['kg', 'kg'],
] as const;

function readDraft(key: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Draft> | null;
    // A draft from an older version of the app, or a damaged one, is ignored, not trusted.
    return value && Array.isArray(value.entries) && typeof value.date === 'string'
      ? (value as Draft)
      : null;
  } catch {
    return null;
  }
}

function writeDraft(key: string, draft: Draft | null): void {
  try {
    if (draft) window.localStorage.setItem(key, JSON.stringify(draft));
    else window.localStorage.removeItem(key);
  } catch {
    // Storage blocked: the draft lives only as long as this screen.
  }
}

/** Drafts for days more than two weeks ago were abandoned: don't keep training data around. */
function pruneOldDrafts(today: string): void {
  try {
    const cutoff = addDays(today, -14);
    for (const k of Object.keys(window.localStorage)) {
      const date = /^draft:[^:]+:(\d{4}-\d{2}-\d{2}):/.exec(k)?.[1];
      if (date && date < cutoff) window.localStorage.removeItem(k);
    }
  } catch {
    // Storage blocked: nothing to prune.
  }
}

/** Keep the screen on while logging (where the browser allows it). */
function useWakeLock(): void {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let active = true;
    const request = () => {
      if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then(
        (l) => {
          if (active) lock = l;
          else void l.release();
        },
        () => undefined,
      );
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', request);
      void lock?.release();
    };
  }, []);
}

export function LogPage() {
  const [params] = useSearchParams();
  const { selected } = useAthlete();
  const data = useAppData();
  const sessionId = params.get('session');
  const editing = sessionId ? data.sessions.find((s) => s.id === sessionId) : undefined;
  // A planned day belongs to its block's athlete, whichever name tab is showing.
  const plannedFor = data.blocks.find((b) => b.id === params.get('block'))?.data.athleteId;
  const athleteId = editing?.data.athleteId ?? plannedFor ?? selected?.id;
  const athlete = data.athletes.find((a) => a.id === athleteId);
  const dateParam = params.get('date');
  const date =
    editing?.data.date ?? (dateParam && isIsoDate(dateParam) ? dateParam : todayIn(new Date()));

  // The planned day: from the URL, or, editing a session, the day it was logged for.
  const planned = editing?.data.planned;
  const refBlock = data.blocks.find((b) => b.id === (planned?.blockId ?? params.get('block')));
  const refWeek = planned?.week ?? Number(params.get('week'));
  const refDayNumber = planned?.day ?? Number(params.get('day'));
  const refDay = refBlock?.data.days.find((d) => d.week === refWeek && d.day === refDayNumber);
  const ref: PlannedRef | null =
    refBlock && refDay ? { blockId: refBlock.id, block: refBlock.data, day: refDay } : null;

  if (!athlete) {
    return (
      <Page title="Log a session">
        <Problem>
          {sessionId ? 'That session no longer exists.' : 'Choose an athlete first.'}
        </Problem>
        <Link to="/today" className="font-semibold text-plate-blue underline underline-offset-4">
          Back to Today
        </Link>
      </Page>
    );
  }
  const unit = athlete.data.unit;
  // A new session starts with what this athlete wore last time.
  const lastGear = data.sessions
    .filter((s) => s.data.athleteId === athlete.id && s.data.gear && s.data.date <= date)
    .sort((a, b) => b.data.date.localeCompare(a.data.date))[0]?.data.gear;
  const initial = editing
    ? draftFromSession(editing.id, editing.data, unit)
    : draftFromPlan(athlete.id, date, ref, unit, lastGear);
  const key = draftStorageKey(initial);
  return (
    <LogEditor
      key={key}
      storageKey={key}
      // Every planned exercise shows, logged or not, so saving partway loses nothing.
      initial={withPlan(readDraft(key) ?? initial, ref, unit)}
      athleteName={athlete.data.name}
      unit={unit}
      plannedName={
        ref ? `${ref.block.name}, week ${String(ref.day.week)} day ${String(ref.day.day)}` : null
      }
    />
  );
}

function LogEditor({
  storageKey,
  initial,
  athleteName,
  unit,
  plannedName,
}: {
  storageKey: string;
  initial: Draft;
  athleteName: string;
  unit: 'lb' | 'kg';
  plannedName: string | null;
}) {
  useWakeLock();
  useEffect(() => {
    pruneOldDrafts(todayIn(new Date()));
  }, []);
  const data = useAppData();
  const { save, remove } = useData();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = {
    add: useId(),
    notes: useId(),
    bw: useId(),
    painWhere: useId(),
    painWhat: useId(),
    cardio: useId(),
    sleeves: useId(),
    belt: useId(),
  };
  const gear = draft.gear ?? {};
  const setGear = (next: Gear) => {
    const { sleeves, belt } = next;
    update({
      ...draft,
      gear: { ...(sleeves ? { sleeves } : {}), ...(belt === undefined ? {} : { belt }) },
    });
  };
  const exercises = useMemo(
    () => new Map(data.exercises.map((e) => [e.id, e.data] as [string, Exercise])),
    [data.exercises],
  );
  const sortedExercises = useMemo(
    () => [...data.exercises].sort((a, b) => a.data.name.localeCompare(b.data.name)),
    [data.exercises],
  );
  const [adding, setAdding] = useState('');

  const update = (next: Draft) => {
    setDraft(next);
    writeDraft(storageKey, next);
  };
  const updateEntry = (k: string, fn: (e: DraftEntry) => DraftEntry) => {
    update({ ...draft, entries: draft.entries.map((e) => (e.key === k ? fn(e) : e)) });
  };

  async function submit() {
    setError(null);
    const result = toSession(
      draft,
      unit,
      (id) => exercises.get(id)?.loadType === 'bodyweight',
      (id) => exercises.get(id)?.name,
    );
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    // Checked here so a typo is caught before the round trip; the server checks again.
    const check = sessionSchema.safeParse({
      ...result.session,
      createdAt: new Date().toISOString(),
    });
    if (!check.success) {
      setError('Some numbers are out of range. Check loads, reps, RPE and rep times.');
      return;
    }
    setBusy(true);
    try {
      await save('session', draft.sessionId, result.session);
      writeDraft(storageKey, null);
      await navigate('/today');
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : 'Saving failed. Your sets are kept on this phone; try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteSession() {
    if (!draft.sessionId) return;
    setBusy(true);
    try {
      await remove('session', draft.sessionId);
      writeDraft(storageKey, null);
      await navigate('/today');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Deleting failed. Try again.');
      setBusy(false);
    }
  }

  return (
    <Page title={plannedName ?? (draft.sessionId ? 'Edit session' : 'Unplanned session')}>
      <p className="-mt-4 text-iron-2">
        {athleteName} · {formatDay(draft.date)}
      </p>
      {draft.entries.map((entry) => (
        <EntryCard
          key={entry.key}
          entry={entry}
          exercise={exercises.get(entry.exerciseId)}
          plannedName={entry.planned ? exercises.get(entry.planned.exerciseId)?.name : undefined}
          choices={sortedExercises}
          onSwap={(exerciseId) => {
            update(swapEntry(draft, entry.key, exerciseId));
          }}
          unit={unit}
          last={lastTime(data.sessions, draft.athleteId, entry.exerciseId, draft.date)}
          onChange={(fn) => {
            updateEntry(entry.key, fn);
          }}
          onRemove={() => {
            update({ ...draft, entries: draft.entries.filter((e) => e.key !== entry.key) });
          }}
        />
      ))}

      <section className="flex flex-col gap-2" aria-label="Add an exercise">
        <label htmlFor={ids.add} className="font-semibold">
          Add an exercise
        </label>
        <div className="flex gap-2">
          <select
            id={ids.add}
            className={field}
            value={adding}
            onChange={(e) => {
              setAdding(e.target.value);
            }}
          >
            <option value="">Choose…</option>
            {sortedExercises.map((e) => (
              <option key={e.id} value={e.id}>
                {e.data.name}
              </option>
            ))}
          </select>
          <Button
            disabled={!adding}
            onClick={() => {
              const ex = data.exercises.find((e) => e.id === adding);
              if (!ex) return;
              const last = lastTime(data.sessions, draft.athleteId, ex.id, draft.date);
              const lastUnit = last?.sets.findLast((s) => s.load)?.load?.unit;
              update({ ...draft, entries: [...draft.entries, newEntry(ex, unit, lastUnit)] });
              setAdding('');
            }}
          >
            Add
          </Button>
        </div>
      </section>

      <section
        className="flex flex-col gap-4 rounded-lg bg-surface p-4"
        aria-label="Session details"
      >
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={ids.bw} className="font-semibold">
              Bodyweight ({unit})
            </label>
            <NumberInput
              id={ids.bw}
              className={field}
              value={draft.bodyweight}
              onValue={(v) => {
                update({ ...draft, bodyweight: v });
              }}
            />
          </div>
          <div>
            <label htmlFor={ids.cardio} className="font-semibold">
              Cardio (minutes)
            </label>
            <NumberInput
              id={ids.cardio}
              className={field}
              integer
              value={draft.cardioMinutes}
              onValue={(v) => {
                update({ ...draft, cardioMinutes: v });
              }}
            />
          </div>
        </div>
        <fieldset className="grid grid-cols-2 gap-3">
          <legend className="mb-1 font-semibold">Gear</legend>
          <div>
            <label htmlFor={ids.sleeves} className="text-small text-iron-2">
              Knee sleeves
            </label>
            <select
              id={ids.sleeves}
              className={field}
              value={gear.sleeves ?? ''}
              onChange={(e) => {
                const v = e.target.value;
                setGear({
                  ...(v === 'stiff' || v === 'regular' || v === 'none' ? { sleeves: v } : {}),
                  ...(gear.belt === undefined ? {} : { belt: gear.belt }),
                });
              }}
            >
              <option value="">Not noted</option>
              <option value="stiff">Stiff</option>
              <option value="regular">Regular</option>
              <option value="none">None</option>
            </select>
          </div>
          <div>
            <label htmlFor={ids.belt} className="text-small text-iron-2">
              Belt
            </label>
            <select
              id={ids.belt}
              className={field}
              value={gear.belt === undefined ? '' : gear.belt ? 'yes' : 'no'}
              onChange={(e) => {
                const v = e.target.value;
                setGear({
                  ...(gear.sleeves ? { sleeves: gear.sleeves } : {}),
                  ...(v === '' ? {} : { belt: v === 'yes' }),
                });
              }}
            >
              <option value="">Not noted</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </div>
        </fieldset>
        <div>
          <label htmlFor={ids.notes} className="font-semibold">
            Notes
          </label>
          <textarea
            id={ids.notes}
            className={`${field} min-h-20 py-2`}
            maxLength={1000}
            value={draft.notes}
            onChange={(e) => {
              update({ ...draft, notes: e.target.value });
            }}
          />
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="font-semibold">Pain or injury</legend>
          <p className="text-small text-iron-2">
            Anything noted here becomes a “see a physio or doctor” question in the report, never
            training advice.
          </p>
          <label htmlFor={ids.painWhere} className="sr-only">
            Where
          </label>
          <input
            id={ids.painWhere}
            className={field}
            placeholder="Where (e.g. left knee)"
            maxLength={80}
            value={draft.pain?.where ?? ''}
            onChange={(e) => {
              update({ ...draft, pain: { where: e.target.value, what: draft.pain?.what ?? '' } });
            }}
          />
          <label htmlFor={ids.painWhat} className="sr-only">
            What happened
          </label>
          <input
            id={ids.painWhat}
            className={field}
            placeholder="What happened"
            maxLength={500}
            value={draft.pain?.what ?? ''}
            onChange={(e) => {
              update({ ...draft, pain: { where: draft.pain?.where ?? '', what: e.target.value } });
            }}
          />
        </fieldset>
      </section>

      <div role="alert">{error && <Problem>{error}</Problem>}</div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void submit()}>
          {busy ? 'Saving…' : 'Save session'}
        </Button>
        <Button
          kind="quiet"
          disabled={busy}
          onClick={() => {
            writeDraft(storageKey, null);
            void navigate('/today');
          }}
        >
          Discard changes
        </Button>
        {draft.sessionId && (
          <Button kind="subtle" disabled={busy} onClick={() => void deleteSession()}>
            Delete session
          </Button>
        )}
      </div>
    </Page>
  );
}

/** Full class names, so Tailwind sees every colour it must generate. */
const PLATE_BG: Record<Plate['color'], string> = {
  'plate-red': 'bg-plate-red',
  'plate-blue': 'bg-plate-blue',
  'plate-yellow': 'bg-plate-yellow',
  'plate-green': 'bg-plate-green',
  iron: 'bg-iron',
  'iron-2': 'bg-iron-2',
};

function PlateStrip({ load, unit }: { load: number; unit: 'lb' | 'kg' }) {
  const plates = platesPerSide(load, unit);
  if (!plates) return null;
  return (
    <div
      className="flex items-center gap-1"
      aria-label={`Per side: ${plates.length ? plates.map((p) => p.weight).join(', ') : 'bar only'}`}
      role="img"
    >
      <span className="h-1 w-6 rounded-full bg-iron-2" />
      {plates.map((p, i) => (
        <span
          key={i}
          className={`w-2.5 rounded-sm ${PLATE_BG[p.color]}`}
          style={{ height: `${String(14 + Math.min(p.weight, 25) * 0.9)}px` }}
        />
      ))}
      {plates.length === 0 && <span className="text-small text-iron-2">bar</span>}
    </div>
  );
}

function EntryCard({
  entry,
  exercise,
  plannedName,
  choices,
  onSwap,
  unit,
  last,
  onChange,
  onRemove,
}: {
  entry: DraftEntry;
  exercise: Exercise | undefined;
  /** The planned exercise's name (for a swap, the one it replaced). */
  plannedName: string | undefined;
  choices: { id: string; data: Exercise }[];
  onSwap: (exerciseId: string) => void;
  unit: 'lb' | 'kg';
  last: ReturnType<typeof lastTime>;
  onChange: (fn: (e: DraftEntry) => DraftEntry) => void;
  onRemove: () => void;
}) {
  const headingId = useId();
  const swapId = useId();
  const [swapping, setSwapping] = useState(false);
  const [swapTo, setSwapTo] = useState('');
  // Only a plan line with no set done yet can be swapped (done sets belong to their exercise).
  const canSwap =
    (entry.prescriptionId ?? entry.replaces) !== undefined && !entry.sets.some((s) => s.done);
  const activeIndex = entry.sets.findIndex((s) => !s.done);
  const setAt = (i: number, patch: Partial<DraftSet>) => {
    onChange((e) => ({ ...e, sets: e.sets.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  };
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-lg bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id={headingId} className="text-lead font-semibold">
            {exercise?.name ?? 'Unknown exercise'}
          </h2>
          {entry.replaces && (
            <p className="text-small text-iron-2">
              Instead of {plannedName ?? 'the planned exercise'}
            </p>
          )}
          {entry.planned && <p className="scoreboard">{prescriptionText(entry.planned)}</p>}
          <p className="text-small text-iron-2">
            {last ? `Last time: ${setsText(last.sets, unit)}` : 'No earlier sets'}
          </p>
        </div>
        <div className="flex gap-1">
          {canSwap && !swapping && (
            <Button
              kind="quiet"
              aria-label={`Swap ${exercise?.name ?? 'exercise'}`}
              onClick={() => {
                setSwapping(true);
              }}
            >
              Swap
            </Button>
          )}
          <Button
            kind="subtle"
            onClick={onRemove}
            aria-label={`Remove ${exercise?.name ?? 'exercise'}`}
          >
            Remove
          </Button>
        </div>
      </div>
      {swapping && canSwap && (
        <div className="flex flex-col gap-2 rounded-md border border-iron p-3">
          <label htmlFor={swapId} className="font-semibold">
            Do instead
          </label>
          <select
            id={swapId}
            className={field}
            value={swapTo}
            onChange={(e) => {
              setSwapTo(e.target.value);
            }}
          >
            <option value="">Choose…</option>
            {choices
              .filter((c) => c.id !== entry.exerciseId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.data.name}
                </option>
              ))}
          </select>
          <p className="text-small text-iron-2">
            The plan stays as written. After saving, Today offers to change the plan too.
          </p>
          <div className="flex gap-2">
            <Button
              disabled={!swapTo}
              onClick={() => {
                onSwap(swapTo);
                setSwapping(false);
                setSwapTo('');
              }}
            >
              Swap
            </Button>
            <Button
              kind="quiet"
              onClick={() => {
                setSwapping(false);
                setSwapTo('');
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
      {entry.replaces && entry.planned && canSwap && !swapping && (
        <div>
          <Button
            kind="quiet"
            onClick={() => {
              if (entry.planned) onSwap(entry.planned.exerciseId);
            }}
          >
            Back to {plannedName ?? 'the plan'}
          </Button>
        </div>
      )}
      <ol className="flex flex-col gap-2">
        {entry.sets.map((s, i) =>
          i === activeIndex ? (
            <ActiveSet
              key={i}
              index={i}
              set={s}
              barbell={exercise?.loadType === 'barbell'}
              onChange={(patch) => {
                setAt(i, patch);
              }}
              onUnit={(u) => {
                onChange((e) => withUnit(e, i, u));
              }}
            />
          ) : (
            <li
              key={i}
              className="flex min-h-11 items-center justify-between gap-2 border-b border-hairline pb-2 last:border-b-0"
            >
              <span className={`tabular ${s.done ? '' : 'text-iron-2'}`}>
                {String(i + 1)}.{' '}
                {s.load !== null
                  ? `${String(s.load)} ${s.unit}`
                  : exercise?.loadType === 'bodyweight'
                    ? 'BW'
                    : 'no weight'}{' '}
                × {s.reps ?? '–'}
                {s.rpe !== null ? ` · RPE ${String(s.rpe)}` : ''}
                {s.repTime !== null ? ` · ${String(s.repTime)}s` : ''}
                {s.done ? (s.made ? ' ✓' : ' · missed') : ''}
              </span>
              {s.done && (
                <Button
                  kind="quiet"
                  aria-label={`Edit set ${String(i + 1)}`}
                  onClick={() => {
                    setAt(i, { done: false });
                  }}
                >
                  Edit
                </Button>
              )}
            </li>
          ),
        )}
      </ol>
      <div>
        <Button
          kind="quiet"
          onClick={() => {
            onChange((e) => ({ ...e, sets: [...e.sets, nextSet(e, unit)] }));
          }}
        >
          Add set
        </Button>
      </div>
    </section>
  );
}

function ActiveSet({
  index,
  set,
  barbell,
  onChange,
  onUnit,
}: {
  index: number;
  set: DraftSet;
  barbell: boolean;
  onChange: (patch: Partial<DraftSet>) => void;
  onUnit: (unit: DraftSet['unit']) => void;
}) {
  const ids = { load: useId(), reps: useId(), rpe: useId(), time: useId(), missed: useId() };
  const [big, small] = set.unit === 'kg' ? [2.5, 1.25] : [5, 2.5];
  const bump = (by: number) => {
    onChange({ load: Math.max(0, Math.round(((set.load ?? 0) + by) * 4) / 4) });
  };
  return (
    <li className="flex flex-col gap-3 rounded-md border border-iron p-3">
      <p className="text-small font-semibold">Set {String(index + 1)}</p>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <label htmlFor={ids.load} className="text-small text-iron-2">
            Load ({set.unit})
          </label>
          <NumberInput
            id={ids.load}
            className="scoreboard mt-1 block w-36 rounded-md border border-iron-2 bg-chalk px-2 text-hero text-iron"
            value={set.load}
            placeholder="—"
            onValue={(v) => {
              onChange({ load: v });
            }}
          />
          {barbell && set.load !== null && <PlateStrip load={set.load} unit={set.unit} />}
        </div>
        <div className="flex flex-col items-end gap-2">
          {/* Some machines read only kg, some only lb: the number stays, only its unit changes. */}
          <Segmented
            label={`Unit for set ${String(index + 1)}`}
            options={UNITS}
            value={set.unit}
            onChange={onUnit}
          />
          <div className="flex gap-1">
            {[-big, -small, small, big].map((by) => (
              <Button
                key={by}
                kind="quiet"
                className="border border-hairline"
                aria-label={`${by > 0 ? 'Add' : 'Take off'} ${String(Math.abs(by))} ${set.unit}`}
                onClick={() => {
                  bump(by);
                }}
              >
                {by > 0 ? '+' : '−'}
                {Math.abs(by)}
              </Button>
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label htmlFor={ids.reps} className="text-small text-iron-2">
            Reps
          </label>
          <NumberInput
            id={ids.reps}
            integer
            className={`${field} scoreboard text-lead`}
            value={set.reps}
            onValue={(v) => {
              onChange({ reps: v });
            }}
          />
        </div>
        <div>
          <label htmlFor={ids.rpe} className="text-small text-iron-2">
            RPE
          </label>
          <select
            id={ids.rpe}
            className={field}
            value={set.rpe ?? ''}
            onChange={(e) => {
              onChange({ rpe: e.target.value === '' ? null : Number(e.target.value) });
            }}
          >
            <option value="">—</option>
            {RPE_CHOICES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={ids.time} className="text-small text-iron-2">
            Rep time (s)
          </label>
          <NumberInput
            id={ids.time}
            className={field}
            value={set.repTime}
            onValue={(v) => {
              onChange({ repTime: v });
            }}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={ids.missed} className="flex min-h-11 items-center gap-2">
          <input
            id={ids.missed}
            type="checkbox"
            className="size-5"
            checked={!set.made}
            onChange={(e) => {
              onChange({ made: !e.target.checked });
            }}
          />
          Missed
        </label>
        <Button
          onClick={() => {
            onChange({ done: true });
          }}
        >
          Set {String(index + 1)} done
        </Button>
      </div>
    </li>
  );
}
