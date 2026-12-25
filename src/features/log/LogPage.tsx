/**
 * Logging a session. Starts from the plan (or a saved session to edit) and saves to the server as
 * it goes: right away when a set is marked done, a moment after any other change, and on leaving.
 * The phone keeps its own copy until Finish, so a save that fails for want of signal loses
 * nothing and is tried again. Keeps the screen awake. The set being done gets the big load
 * readout and the plate strip; done sets collapse to one line.
 *
 * URL: /log?date=…&block=…&week=…&day=… (planned), /log?date=… (unplanned), /log?session=… (edit).
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../../app/api';
import { useAthlete } from '../../app/athleteContext';
import { useAppData, useData } from '../../app/dataContext';
import { NumberInput } from '../../app/NumberInput';
import { Segmented } from '../../app/Segmented';
import { Button, Page, Problem } from '../../app/ui';
import { leftoverPass, pruneOldDrafts, readDraft, writeDraft } from '../../app/draftStore';
import { formatDay, isIsoDate, todayIn } from '../../lib/dates';
import {
  draftFromPlan,
  draftFromSession,
  draftStorageKey,
  entryGroups,
  followSingle,
  newEntry,
  nextSet,
  phoneCopy,
  removeEntry,
  restoreEntry,
  sessionForPlanned,
  singleFor,
  swapEntry,
  moveEntry,
  toSession,
  withPlan,
  withUnit,
  type Draft,
  type DraftEntry,
  type DraftSet,
  type EarlierSingleFor,
} from '../../lib/logDraft';
import { platesPerSide, type Plate } from '../../lib/plates';
import {
  sessionSchema,
  type Athlete,
  type Exercise,
  type Gear,
  type Groove,
} from '../../lib/schemas';
import {
  expectedTime,
  pastSingles,
  ratedTimes,
  rpeFromTime,
  usualLine,
  type Expected,
  type Rated,
  type TimeRpe,
  type UsualLine,
} from '../../lib/speedGuide';
import type { Weight } from '../../lib/commonSchemas';
import { MIN_ESTIMATE_RPE } from '../../lib/e1rm';
import { earlierSingle, suggestSingle, targetRpe, type OfSingleLoad } from '../../lib/singleLoad';
import { toKg } from '../../lib/units';
import { heaviestWorking } from '../../lib/stepLoad';
import { lastTime, prescriptionText, setsText, type PlannedRef } from '../../lib/today';

const field =
  'block min-h-11 w-full rounded-md border border-iron-2 bg-surface px-3 text-body text-iron tabular';
/** One exercise's rep-time history for this athlete: the usual line and the rated sets. */
interface SpeedHistory {
  line: UsualLine | null;
  rated: Rated[];
  timedRep: Athlete['timedRep'];
}

/** The one-tap feel rating under a main lift; tapping the chosen one again clears it. */
const GROOVE_CHOICES: readonly (readonly [Groove, string])[] = [
  ['off', 'Off'],
  ['okay', 'Okay'],
  ['grooved', 'Grooved'],
];

const RPE_CHOICES = Array.from({ length: 21 }, (_, i) => i / 2);
const UNITS = [
  ['lb', 'lb'],
  ['kg', 'kg'],
] as const;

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
  // A planned day belongs to its block's athlete, whichever name tab is showing.
  const blockParam = params.get('block');
  const plannedFor = data.blocks.find((b) => b.id === blockParam)?.data.athleteId;
  // A planned day already saved opens its session, so it's never logged twice.
  const savedPlanned =
    !sessionId && blockParam && plannedFor
      ? sessionForPlanned(data.sessions, plannedFor, {
          blockId: blockParam,
          week: Number(params.get('week')),
          day: Number(params.get('day')),
        })
      : undefined;
  const editId = sessionId ?? savedPlanned;
  const editing = editId ? data.sessions.find((s) => s.id === editId) : undefined;
  // An unplanned session belongs to the name tab showing when it was opened.
  const [openedFor] = useState(selected?.id);
  const athleteId = editing?.data.athleteId ?? plannedFor ?? openedFor ?? selected?.id;
  const athlete = data.athletes.find((a) => a.id === athleteId);
  // Tapping another name tab while logging leaves for that athlete's Today; the session saves on
  // the way out (the editor saves on leaving) and reopens from its own Today. Only a change of tab
  // counts: a session opened while another name tab was showing stays open.
  const navigate = useNavigate();
  const shownTab = useRef(selected?.id);
  useEffect(() => {
    const was = shownTab.current;
    shownTab.current = selected?.id;
    if (was !== undefined && selected && selected.id !== was && selected.id !== athleteId) {
      void navigate('/today');
    }
  }, [selected, athleteId, navigate]);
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
  // A line planned as steps from last time counts from the heaviest working set of last time.
  const stepBase = (exerciseId: string) =>
    heaviestWorking(lastTime(data.sessions, athlete.id, exerciseId, date)?.sets ?? []);
  const initial = editing
    ? draftFromSession(editing.id, editing.data, unit)
    : draftFromPlan(athlete.id, date, ref, unit, lastGear, stepBase);
  const key = draftStorageKey(initial);
  // A day planned without its own single takes its % from the week's last one.
  const earlier: EarlierSingleFor = (entry) =>
    ref && entry.prescriptionId
      ? earlierSingle(
          entry.prescriptionId,
          ref.day.items,
          data.sessions.map((s) => s.data),
          { athleteId: athlete.id, date },
        )
      : null;
  return (
    <LogEditor
      key={key}
      storageKey={key}
      // Every planned exercise shows, logged or not, so saving partway loses nothing.
      initial={followSingle(
        withPlan(
          phoneCopy(
            readDraft(key),
            editing,
            unit,
            (id) => data.exercises.find((e) => e.id === id)?.data.loadType === 'bodyweight',
          ) ?? initial,
          ref,
          unit,
          stepBase,
        ),
        earlier,
      )}
      earlier={earlier}
      athleteName={athlete.data.name}
      unit={unit}
      timedRep={athlete.data.timedRep}
      plannedName={
        ref ? `${ref.block.name}, week ${String(ref.day.week)} day ${String(ref.day.day)}` : null
      }
    />
  );
}

function LogEditor({
  storageKey,
  initial,
  earlier,
  athleteName,
  unit,
  timedRep,
  plannedName,
}: {
  storageKey: string;
  initial: Draft;
  /** The single a line counts from on a day planned without its own. */
  earlier: EarlierSingleFor;
  athleteName: string;
  unit: 'lb' | 'kg';
  timedRep: Athlete['timedRep'];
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
  /** How the last save went, shown under the session ("Saved", "Not saved yet: …"). */
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Exercises removed on this screen, each with where it was, so Undo can put it back. */
  const [removed, setRemoved] = useState<{ entry: DraftEntry; index: number }[]>([]);
  // The newest draft, for saves that finish after more changes were made.
  const latest = useRef(initial);
  // Set by Finish, Discard and Delete: nothing more is saved from this screen.
  const closed = useRef(false);
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  // Where the phone's copy is kept: an unplanned session moves to its own key once saved, so
  // "Log an unplanned session" on the same day starts a new one.
  const storedAt = useRef(storageKey);
  const ids = {
    add: useId(),
    notes: useId(),
    bw: useId(),
    painWhere: useId(),
    painWhat: useId(),
    cardio: useId(),
    dayLink: useId(),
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
  const pastSessions = useMemo(() => data.sessions.map((s) => s.data), [data.sessions]);
  /** The athlete's own rep-time history for one exercise, behind the guides under a set. */
  const speedFor = (exerciseId: string): SpeedHistory => ({
    line: usualLine(
      pastSingles(
        pastSessions,
        draft.athleteId,
        exerciseId,
        draft.date,
        exercises.get(exerciseId)?.lift === 'squat' ? draft.gear?.sleeves === 'stiff' : null,
      ),
    ),
    rated: ratedTimes(pastSessions, draft.athleteId, exerciseId, draft.date, timedRep),
    timedRep,
  });

  const keep = (next: Draft) => {
    latest.current = next;
    setDraft(next);
    const k = draftStorageKey(next);
    writeDraft(k, next);
    if (k !== storedAt.current) {
      writeDraft(storedAt.current, null);
      storedAt.current = k;
    }
  };
  /** The session id the app-open pass gave this draft, if Log hasn't taken it yet. */
  const adoptStoredId = () => {
    const stored = readDraft(storedAt.current);
    if (!latest.current.sessionId && stored?.sessionId) {
      keep({ ...latest.current, sessionId: stored.sessionId });
    }
  };
  const update = (next: Draft) => {
    const prev = latest.current;
    // A change built from an earlier render keeps the session id a save has made since.
    const withId =
      prev.sessionId && !next.sessionId ? { ...next, sessionId: prev.sessionId } : next;
    keep({ ...followSingle(withId, earlier), unsaved: true });
    // A set just marked done saves now; typing waits for a pause.
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => void autosave(),
      doneCount(withId) > doneCount(prev) ? 0 : 1500,
    );
  };
  const updateEntry = (k: string, fn: (e: DraftEntry) => DraftEntry) => {
    update({ ...draft, entries: draft.entries.map((e) => (e.key === k ? fn(e) : e)) });
  };

  // The exercises as shown: a removed one keeps its place, as a line with Undo.
  const rows = draft.entries.map((entry) => ({ entry, gone: false }));
  for (const r of [...removed].reverse()) rows.splice(r.index, 0, { entry: r.entry, gone: true });

  // A last warm-up, single and back-offs share one card, a removed line between them included.
  const cards: { group: DraftEntry[] | null; rows: typeof rows }[] = [];
  const joined = entryGroups(draft.entries).filter((g) => g.length > 1);
  rows.forEach((row, i) => {
    const open = cards[cards.length - 1];
    const inOpen = (r: (typeof rows)[number]) => !r.gone && open?.group?.includes(r.entry);
    const joins = inOpen(row) === true || (row.gone && rows.slice(i).some(inOpen));
    if (joins) open?.rows.push(row);
    else {
      const group = row.gone ? undefined : joined.find((g) => g.includes(row.entry));
      cards.push({ group: group ?? null, rows: [row] });
    }
  });

  /** What to try for a single planned at an RPE, from the last warm-up single done above it. */
  const tipFor = (entry: DraftEntry): SingleTip | null => {
    const plan = entry.planned;
    const target = plan ? targetRpe(plan) : null;
    if (!plan || entry.replaces || target === null) return null;
    if (plan.reps.kind !== 'fixed' || plan.reps.n !== 1) return null;
    if (plan.load.kind !== 'open' && plan.load.kind !== 'percent') return null;
    if (plan.tag === 'warm-up' || plan.tag === 'last-warm-up') return null;
    const warmUps = draft.entries
      .slice(0, draft.entries.indexOf(entry))
      .filter((e) => e.exerciseId === entry.exerciseId)
      .flatMap((e) => e.sets)
      .filter((s) => s.tag === 'last-warm-up' && s.reps === 1);
    if (warmUps.length === 0) return null;
    const w = warmUps.findLast((s) => s.done && s.made);
    if (typeof w?.load !== 'number') {
      return { text: 'Log the last warm-up with its RPE to get a weight to try.', use: null };
    }
    if (w.rpe === null) {
      return { text: 'Rate the last warm-up’s RPE to get a weight to try.', use: null };
    }
    if (w.rpe < MIN_ESTIMATE_RPE) {
      return {
        text: `RPE ${String(w.rpe)} is too easy to suggest a weight from. Choose this one by feel.`,
        use: null,
      };
    }
    const weight = { value: w.load, unit: w.unit };
    const s = suggestSingle(
      { weight, rpe: w.rpe, repTime: w.repTime },
      target,
      speedFor(entry.exerciseId).line,
      // Singles only, whichever rep this athlete times.
      ratedTimes(pastSessions, draft.athleteId, entry.exerciseId, draft.date, 'first'),
    );
    if (!s) return null;
    const time = s.seconds === null ? '' : `, about ${s.seconds.toFixed(1)} s`;
    const moved = s.speed ? `, moved ${s.speed} a little for its rep time` : '';
    return {
      text: `Try ${weightText(s.weight)} for RPE ${String(target)}${time}.`,
      why: `From ${weightText(weight)} at RPE ${String(w.rpe)}${moved}.`,
      use: s.weight,
    };
  };

  /** The session to save, or why it can't be saved yet. */
  function asSession(d: Draft) {
    const result = toSession(
      d,
      unit,
      (id) => exercises.get(id)?.loadType === 'bodyweight',
      (id) => exercises.get(id)?.name,
    );
    if (!result.ok) return result;
    // Checked here so a typo is caught before the round trip; the server checks again.
    const check = sessionSchema.safeParse({
      ...result.session,
      createdAt: new Date().toISOString(),
    });
    return check.success
      ? result
      : {
          ok: false as const,
          reason: 'Some numbers are out of range. Check loads, reps, RPE and rep times.',
        };
  }

  /**
   * Save the newest draft if it has changes the server doesn't. One save runs at a time; a change
   * made meanwhile is saved right after. A draft that can't be saved yet (a done set with no
   * reps) waits: Finish says what's missing.
   */
  function autosave(): Promise<void> {
    // Read through a call: the loop's own `again.current = false` would narrow it to false.
    const changedSince = () => again.current;
    if (running.current) {
      again.current = true;
      return running.current;
    }
    const run = (async () => {
      // The app-open pass may be saving this very draft: wait, then take its session id.
      await leftoverPass();
      adoptStoredId();
      do {
        again.current = false;
        const d = latest.current;
        if (closed.current || d.unsaved !== true) break;
        const result = asSession(d);
        if (!result.ok) {
          // A session already saved shouldn't keep saying "Saved" while this change waits.
          if (d.sessionId) setSaveNote(`Not saved yet. ${result.reason}`);
          break;
        }
        setSaveNote('Saving…');
        try {
          const id = await save('session', d.sessionId, result.session);
          const now = latest.current;
          // Saved as it is now, unless it changed during the save (that change saves next).
          keep(now === d ? { ...now, sessionId: id, unsaved: false } : { ...now, sessionId: id });
          setSaveNote(now === d ? 'Saved' : 'Saving…');
        } catch (e) {
          // Status 0: the request never reached the server.
          setSaveNote(
            e instanceof ApiError && e.status !== 0
              ? `Not saved: ${e.message}`
              : 'Not saved yet: no connection. Your sets are kept on this phone and save when the signal is back.',
          );
          break;
        }
      } while (changedSince());
    })();
    running.current = run;
    return run.finally(() => {
      running.current = null;
    });
  }

  // On opening: changes left unsaved last time (no signal) save now. A save is also tried when
  // the phone comes back online, when the app goes to the background, and on leaving this screen.
  // The newest autosave is used through a ref, so these listeners are added once.
  const autosaveRef = useRef(autosave);
  useEffect(() => {
    autosaveRef.current = autosave;
  });
  useEffect(() => {
    const now = () => {
      window.clearTimeout(timer.current);
      void autosaveRef.current();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') now();
    };
    if (latest.current.unsaved === true) now();
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('online', now);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('online', now);
      now();
    };
  }, []);

  /** Stop saving from this screen, letting a save already under way finish first. */
  async function close() {
    closed.current = true;
    window.clearTimeout(timer.current);
    await running.current;
    await leftoverPass();
    adoptStoredId();
  }

  async function finish() {
    setError(null);
    const d = latest.current;
    const result = asSession(d);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setBusy(true);
    await close();
    const id = latest.current.sessionId;
    // A change made while the last save finished may have left something missing.
    const final = asSession(latest.current);
    if (!final.ok) {
      closed.current = false;
      setError(final.reason);
      setBusy(false);
      return;
    }
    try {
      if (latest.current.unsaved === true || !id) {
        await save('session', id, final.session);
      }
      writeDraft(storedAt.current, null);
      await navigate('/today');
    } catch (e) {
      // Saving stays on for another try; the phone still has every set.
      closed.current = false;
      setError(
        e instanceof ApiError
          ? e.message
          : 'Saving failed. Your sets are kept on this phone; try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  /** Discard, or Delete session: a session already saved (even by autosave) is deleted. */
  async function throwAway() {
    setBusy(true);
    await close();
    const id = latest.current.sessionId;
    try {
      if (id) await remove('session', id);
      writeDraft(storedAt.current, null);
      await navigate('/today');
    } catch (e) {
      closed.current = false;
      setError(e instanceof ApiError ? e.message : 'Deleting failed. Try again.');
      setBusy(false);
    }
  }

  /** One exercise (or, in a group, one step of it), or the line a removed one leaves. */
  const card = ({ entry, gone }: (typeof rows)[number], inGroup: boolean) =>
    gone ? (
      <RemovedLine
        key={entry.key}
        what={exercises.get(entry.exerciseId)?.name ?? 'Unknown exercise'}
        onUndo={() => {
          setRemoved(removed.filter((r) => r.entry.key !== entry.key));
          // Back where it shows now, among the other removed lines.
          const shown = rows.filter((r) => !r.gone || r.entry.key === entry.key);
          update(
            restoreEntry(
              draft,
              entry,
              shown.findIndex((r) => r.entry.key === entry.key),
            ),
          );
        }}
      />
    ) : (
      <EntryCard
        key={entry.key}
        entry={entry}
        exercise={exercises.get(entry.exerciseId)}
        plannedName={entry.planned ? exercises.get(entry.planned.exerciseId)?.name : undefined}
        choices={sortedExercises}
        onSwap={(exerciseId) => {
          update(swapEntry(draft, entry.key, exerciseId));
        }}
        onMove={(by) => {
          update(moveEntry(draft, entry.key, by));
        }}
        isFirst={draft.entries[0]?.key === entry.key}
        isLast={draft.entries.at(-1)?.key === entry.key}
        unit={unit}
        last={lastTime(data.sessions, draft.athleteId, entry.exerciseId, draft.date)}
        speed={speedFor(entry.exerciseId)}
        // An anchor single on its own plan line counts for the single on the next line.
        singlesAbove={draft.entries
          .slice(0, draft.entries.indexOf(entry))
          .filter((e) => e.exerciseId === entry.exerciseId)
          .flatMap((e) => timedSingles(e.sets))}
        step={inGroup ? stepName(entry) : null}
        tip={tipFor(entry)}
        single={singleFor(draft, entry, earlier)}
        onChange={(fn) => {
          updateEntry(entry.key, fn);
        }}
        onRemove={() => {
          const index = draft.entries.findIndex((e) => e.key === entry.key);
          setRemoved([...removed, { entry, index }]);
          update(removeEntry(draft, entry.key));
        }}
      />
    );

  return (
    <Page title={plannedName ?? (draft.sessionId ? 'Edit session' : 'Unplanned session')}>
      <p className="-mt-4 text-iron-2">
        {athleteName} · {formatDay(draft.date)}
      </p>
      {cards.flatMap(({ group, rows: shownRows }) => {
        const [first] = group ?? [];
        if (!first) return shownRows.map((r) => card(r, false));
        // Named for its back-offs: they make it a group, and any other step can be removed.
        const backOffs = group?.findLast((e) => e.planned?.load.kind === 'ofSingle') ?? first;
        return (
          <GroupCard
            key={`group-${backOffs.key}`}
            name={exercises.get(first.exerciseId)?.name ?? 'Unknown exercise'}
            last={lastTime(data.sessions, draft.athleteId, first.exerciseId, draft.date)}
            unit={unit}
            isFirst={draft.entries[0] === first}
            isLast={draft.entries.at(-1) === group?.at(-1)}
            onMove={(by) => {
              update(moveEntry(draft, first.key, by));
            }}
          >
            {shownRows.map((r) => card(r, true))}
          </GroupCard>
        );
      })}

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
              aria-describedby={ids.dayLink}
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
              aria-describedby={ids.dayLink}
              integer
              value={draft.cardioMinutes}
              onValue={(v) => {
                update({ ...draft, cardioMinutes: v });
              }}
            />
          </div>
          <p id={ids.dayLink} className="col-span-2 text-small text-iron-2">
            These also go in the daily log, cardio as the incline walk.
          </p>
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
      <p role="status" className="text-small text-iron-2 empty:sr-only">
        {saveNote}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void finish()}>
          {busy ? 'Saving…' : 'Finish session'}
        </Button>
        {!draft.sessionId ? (
          <Button kind="quiet" disabled={busy} onClick={() => void throwAway()}>
            Discard
          </Button>
        ) : (
          !confirmDelete && (
            <Button
              kind="subtle"
              disabled={busy}
              onClick={() => {
                setConfirmDelete(true);
              }}
            >
              Delete session
            </Button>
          )
        )}
      </div>
      {draft.sessionId && confirmDelete && (
        <div className="flex flex-col gap-2 rounded-lg border border-plate-red p-4">
          <p>Delete this session and every set in it for good?</p>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={() => void throwAway()}>
              Delete for good
            </Button>
            <Button
              kind="quiet"
              onClick={() => {
                setConfirmDelete(false);
              }}
            >
              Keep it
            </Button>
          </div>
        </div>
      )}
    </Page>
  );
}

const doneCount = (d: Draft) =>
  d.entries.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);

/** Full class names, so Tailwind sees every colour it must generate. */
const PLATE_BG: Record<Plate['color'], string> = {
  'plate-red': 'bg-plate-red',
  'plate-blue': 'bg-plate-blue',
  'plate-yellow': 'bg-plate-yellow',
  'plate-green': 'bg-plate-green',
  iron: 'bg-iron',
  'iron-2': 'bg-iron-2',
};

/** The made, timed singles among sets marked done, for today's shift of the usual rep time. */
function timedSingles(sets: readonly DraftSet[]): { kg: number; repTime: number }[] {
  return sets.flatMap((d) =>
    d.done && d.made && d.reps === 1 && d.load !== null && d.repTime !== null && d.repTime > 0
      ? [{ kg: toKg({ value: d.load, unit: d.unit }), repTime: d.repTime }]
      : [],
  );
}

/** What a "steps from last time" line counts from, said for the athlete at the machine. */
function stepHint(steps: number, last: ReturnType<typeof lastTime>, unit: 'lb' | 'kg'): string {
  const base = heaviestWorking(last?.sets ?? []);
  if (!base) return 'No earlier weight to count from. Pick a weight and log it.';
  const from = `${String(base.value)} ${base.unit}`;
  if (steps === 0) return `Last time’s heaviest set was ${from}.`;
  const pins =
    Math.abs(steps) === 1 ? 'the pin one step' : `the pin ${String(Math.abs(steps))} steps`;
  return `Move ${pins} ${steps > 0 ? 'heavier' : 'lighter'} than ${from}, then type what the stack shows${
    base.unit === unit ? '' : ` (in ${base.unit})`
  }.`;
}

/** A weight to try for a single, or what is needed before one can be suggested. */
interface SingleTip {
  text: string;
  why?: string;
  use: Weight | null;
}

const weightText = (w: Weight) => `${String(w.value)} ${w.unit}`;

/** What a line is called inside a group, where the exercise is named once at the top. */
function stepName(entry: DraftEntry): string {
  const plan = entry.planned;
  if (plan?.load.kind === 'ofSingle') return 'Back-offs';
  if (plan?.tag === 'last-warm-up') return 'Last warm-up';
  if (plan?.tag === 'warm-up') return 'Warm-up';
  if (plan?.reps.kind === 'fixed' && plan.reps.n === 1)
    return plan.sets === 1 ? 'Single' : 'Singles';
  return 'Sets';
}

/** Where a back-off weight comes from: which single, and the rounding. */
function backOffHint(single: ReturnType<typeof singleFor>, load: OfSingleLoad): string {
  if (single === 'none') return 'No single to count from, so choose this weight yourself.';
  if (single === 'missed') return 'Today’s single was missed, so choose this weight yourself.';
  if (single === 'missed-earlier')
    return 'The last single was missed, so choose this weight yourself.';
  if (!single) return 'Fills in from today’s single once it’s done.';
  const exact = Math.round(single.value * load.percent) / 100;
  const which =
    'date' in single
      ? `the ${weightText(single)} single from ${formatDay(single.date)}`
      : `today’s ${weightText(single)} single`;
  return `${String(load.percent)}% of ${which} is ${String(exact)}, to the nearest ${String(load.roundTo)}.`;
}

/** One exercise done as a last warm-up, a single and back-offs: named once, its steps in order. */
function GroupCard({
  name,
  last,
  unit,
  isFirst,
  isLast,
  onMove,
  children,
}: {
  name: string;
  last: ReturnType<typeof lastTime>;
  unit: 'lb' | 'kg';
  isFirst: boolean;
  isLast: boolean;
  onMove: (by: -1 | 1) => void;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 rounded-lg bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id={headingId} className="text-lead font-semibold">
            {name}
          </h2>
          <LastTime last={last} unit={unit} />
        </div>
        <MoveButtons name={name} isFirst={isFirst} isLast={isLast} onMove={onMove} />
      </div>
      {children}
    </section>
  );
}

function LastTime({ last, unit }: { last: ReturnType<typeof lastTime>; unit: 'lb' | 'kg' }) {
  return (
    <p className="text-small text-iron-2">
      {last ? `Last time: ${setsText(last.sets, unit)}` : 'No earlier sets'}
    </p>
  );
}

function MoveButtons({
  name,
  isFirst,
  isLast,
  onMove,
}: {
  name: string;
  isFirst: boolean;
  isLast: boolean;
  onMove: (by: -1 | 1) => void;
}) {
  return (
    <div className="flex gap-1">
      {!isFirst && (
        <Button
          kind="quiet"
          aria-label={`Move ${name} up`}
          onClick={() => {
            onMove(-1);
          }}
        >
          ↑
        </Button>
      )}
      {!isLast && (
        <Button
          kind="quiet"
          aria-label={`Move ${name} down`}
          onClick={() => {
            onMove(1);
          }}
        >
          ↓
        </Button>
      )}
    </div>
  );
}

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

/** What was just removed, with a way back while this screen is open. */
function RemovedLine({ what, onUndo }: { what: string; onUndo: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-hairline px-4 py-1">
      <p role="status">{what} removed</p>
      <Button kind="quiet" aria-label={`Undo removing ${what}`} onClick={onUndo}>
        Undo
      </Button>
    </div>
  );
}

function EntryCard({
  entry,
  exercise,
  plannedName,
  choices,
  onSwap,
  onMove,
  isFirst,
  isLast,
  unit,
  last,
  speed,
  singlesAbove,
  step,
  tip,
  single,
  onChange,
  onRemove,
}: {
  entry: DraftEntry;
  exercise: Exercise | undefined;
  /** The planned exercise's name (for a swap, the one it replaced). */
  plannedName: string | undefined;
  choices: { id: string; data: Exercise }[];
  onSwap: (exerciseId: string) => void;
  /** Move this exercise one place up (-1) or down (1). */
  onMove: (by: -1 | 1) => void;
  isFirst: boolean;
  isLast: boolean;
  unit: 'lb' | 'kg';
  last: ReturnType<typeof lastTime>;
  speed: SpeedHistory;
  /** Today's timed singles of this exercise on the cards above this one. */
  singlesAbove: { kg: number; repTime: number }[];
  /** This line's name inside a group card ("Back-offs"); null when it is a card of its own. */
  step: string | null;
  /** The weight to try for a planned single; null when there is nothing to say. */
  tip: SingleTip | null;
  /** Today's single above this line, for back-offs planned as a share of it. */
  single: ReturnType<typeof singleFor>;
  onChange: (fn: (e: DraftEntry) => DraftEntry) => void;
  onRemove: () => void;
}) {
  const headingId = useId();
  const swapId = useId();
  const [swapping, setSwapping] = useState(false);
  const [swapTo, setSwapTo] = useState('');
  /** Asking first: the exercise has logged sets. */
  const [confirming, setConfirming] = useState(false);
  /** Sets taken off the end, newest last, so Undo can put them back. */
  const [removedSets, setRemovedSets] = useState<DraftSet[]>([]);
  const lastSet = entry.sets[entry.sets.length - 1];
  const lastRemoved = removedSets[removedSets.length - 1];
  const done = entry.sets.filter((s) => s.done).length;
  const exerciseName = exercise?.name ?? 'Unknown exercise';
  const name = step ? `${exerciseName} ${step.toLowerCase()}` : exerciseName;
  const Heading = step ? 'h3' : 'h2';
  // Only a plan line with no set done yet can be swapped (done sets belong to their exercise).
  const canSwap =
    (entry.prescriptionId ?? entry.replaces) !== undefined && !entry.sets.some((s) => s.done);
  const activeIndex = entry.sets.findIndex((s) => !s.done);
  const setAt = (i: number, patch: Partial<DraftSet>) => {
    onChange((e) => ({ ...e, sets: e.sets.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  };
  /** The rep time to expect for a single, from the usual line and today's singles before it. */
  const expectedFor = (s: DraftSet, i: number): Expected | null => {
    if (!speed.line || s.reps !== 1 || s.load === null || !s.made) return null;
    const earlier = [...singlesAbove, ...timedSingles(entry.sets.slice(0, i))];
    return expectedTime(speed.line, toKg({ value: s.load, unit: s.unit }), earlier);
  };
  /** Whether the set's time says how hard it ended: not for a first-rep timer's longer sets. */
  const lastRepTimed = (s: DraftSet) => speed.timedRep !== 'first' || s.reps === 1;
  return (
    <section
      aria-labelledby={headingId}
      className={`flex flex-col gap-3 ${step ? 'border-t border-hairline pt-4' : 'rounded-lg bg-surface p-4'}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <Heading id={headingId} className={step ? 'font-semibold' : 'text-lead font-semibold'}>
            {step ?? exerciseName}
          </Heading>
          {entry.replaces && (
            <p className="text-small text-iron-2">
              Instead of {plannedName ?? 'the planned exercise'}
            </p>
          )}
          {entry.planned && <p className="scoreboard">{prescriptionText(entry.planned)}</p>}
          {entry.planned?.load.kind === 'step' && !entry.replaces && (
            <p className="text-small">{stepHint(entry.planned.load.steps, last, unit)}</p>
          )}
          {entry.planned?.load.kind === 'ofSingle' && !entry.replaces && (
            <p className="text-small">{backOffHint(single, entry.planned.load)}</p>
          )}
          {entry.planned?.note && <p className="text-small text-iron-2">{entry.planned.note}</p>}
          {!step && <LastTime last={last} unit={unit} />}
        </div>
        <div className="flex gap-1">
          {!step && (
            <MoveButtons name={exerciseName} isFirst={isFirst} isLast={isLast} onMove={onMove} />
          )}
          {canSwap && !swapping && (
            <Button
              kind="quiet"
              aria-label={`Swap ${name}`}
              onClick={() => {
                setSwapping(true);
              }}
            >
              Swap
            </Button>
          )}
          <Button
            kind="subtle"
            onClick={() => {
              if (done > 0) setConfirming(true);
              else onRemove();
            }}
            aria-label={step ? `Remove ${name}` : `Remove exercise ${name}`}
          >
            {step ? 'Remove' : 'Remove exercise'}
          </Button>
        </div>
      </div>
      {confirming && done > 0 && (
        <div className="flex flex-col gap-2 rounded-md border border-plate-red p-3">
          <p>
            Remove {name} and its {done === 1 ? 'logged set' : `${String(done)} logged sets`}?
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={onRemove}>Remove all of it</Button>
            <Button
              kind="quiet"
              onClick={() => {
                setConfirming(false);
              }}
            >
              Keep it
            </Button>
          </div>
        </div>
      )}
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
              expected={expectedFor(s, i)}
              tip={done === 0 ? tip : null}
              timeRpe={
                s.made && s.repTime !== null && s.repTime > 0 && lastRepTimed(s)
                  ? rpeFromTime(speed.rated, s.repTime)
                  : null
              }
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
      {lastRemoved && (
        <RemovedLine
          what={`Set ${String(entry.sets.length + 1)}`}
          onUndo={() => {
            setRemovedSets(removedSets.slice(0, -1));
            onChange((e) => ({ ...e, sets: [...e.sets, lastRemoved] }));
          }}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          kind="quiet"
          onClick={() => {
            onChange((e) => ({ ...e, sets: [...e.sets, nextSet(e, unit)] }));
          }}
        >
          Add set
        </Button>
        {lastSet && entry.sets.length > 1 && (
          <Button
            kind="quiet"
            onClick={() => {
              setRemovedSets([...removedSets, lastSet]);
              onChange((e) => ({ ...e, sets: e.sets.slice(0, -1) }));
            }}
          >
            Remove last set
          </Button>
        )}
      </div>
      {exercise?.lift && done > 0 && !(step && entry.planned?.tag === 'last-warm-up') && (
        <Segmented<Groove | ''>
          label="How it felt"
          hideLabel={false}
          options={GROOVE_CHOICES}
          value={entry.groove ?? ''}
          onChange={(v) => {
            onChange((e) => {
              const out = { ...e };
              delete out.groove;
              return v === '' || v === e.groove ? out : { ...out, groove: v };
            });
          }}
        />
      )}
    </section>
  );
}

function ActiveSet({
  index,
  set,
  barbell,
  expected,
  tip,
  timeRpe,
  onChange,
  onUnit,
}: {
  index: number;
  set: DraftSet;
  barbell: boolean;
  /** The rep time a single at this load usually takes; null when the athlete's sets can't say. */
  expected: Expected | null;
  /** A weight to try for this single, or what a suggestion still needs. */
  tip: SingleTip | null;
  /** The RPE the athlete has usually given the rep time typed in; null when they can't say. */
  timeRpe: TimeRpe | null;
  onChange: (patch: Partial<DraftSet>) => void;
  onUnit: (unit: DraftSet['unit']) => void;
}) {
  const ids = {
    load: useId(),
    reps: useId(),
    rpe: useId(),
    time: useId(),
    missed: useId(),
    missedHelp: useId(),
    speed: useId(),
  };
  const [big, small] = set.unit === 'kg' ? [2.5, 1.25] : [5, 2.5];
  const bump = (by: number) => {
    onChange({ load: Math.max(0, Math.round(((set.load ?? 0) + by) * 4) / 4) });
  };
  return (
    <li className="flex flex-col gap-3 rounded-md border border-iron p-3">
      <p className="text-small font-semibold">Set {String(index + 1)}</p>
      {tip && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className={tip.use ? 'font-semibold' : 'text-small text-iron-2'}>{tip.text}</p>
            {tip.why && <p className="text-small text-iron-2">{tip.why}</p>}
          </div>
          {tip.use && !(set.load === tip.use.value && set.unit === tip.use.unit) && (
            <Button
              kind="quiet"
              className="border border-hairline"
              onClick={() => {
                if (tip.use) onChange({ load: tip.use.value, unit: tip.use.unit });
              }}
            >
              Use {weightText(tip.use)}
            </Button>
          )}
        </div>
      )}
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
            aria-describedby={expected || timeRpe ? ids.speed : undefined}
            value={set.repTime}
            onValue={(v) => {
              onChange({ repTime: v });
            }}
          />
        </div>
      </div>
      {(expected ?? timeRpe) && (
        <div id={ids.speed} className="flex flex-col gap-1 text-small text-iron-2">
          {expected && (
            <p>
              {expected.today !== null &&
                `Today’s singles point to about ${String(expected.today)} s. `}
              Usual for a single here: about {String(expected.usual)} s ({String(expected.low)} to{' '}
              {String(expected.high)}).
            </p>
          )}
          {timeRpe && (
            <p>
              You’ve usually rated this rep time RPE {String(timeRpe.rpe)} ({String(timeRpe.low)} to{' '}
              {String(timeRpe.high)}).
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={ids.missed} className="flex min-h-11 items-center gap-2">
          <input
            id={ids.missed}
            type="checkbox"
            className="size-5"
            checked={!set.made}
            aria-describedby={set.made ? undefined : ids.missedHelp}
            onChange={(e) => {
              const missed = e.target.checked;
              // Reps are reps done: the failed rep comes off, and back on if unticked
              // (coach, 2026-12-09).
              const reps =
                set.reps === null ? null : missed ? Math.max(0, set.reps - 1) : set.reps + 1;
              onChange({ made: !missed, reps });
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
      {!set.made && (
        <p id={ids.missedHelp} className="text-small text-iron-2">
          Reps are the ones you got before the miss.
        </p>
      )}
    </li>
  );
}
