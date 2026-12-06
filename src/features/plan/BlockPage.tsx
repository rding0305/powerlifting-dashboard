/**
 * One block: settings, a week switcher, each day's prescriptions (edit, add, remove, reorder),
 * copy a week with progression, and one Save for all of it. Edits are held here until Save, so
 * a block is written once rather than on every change.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ApiError } from '../../app/api';
import { useAthlete } from '../../app/athleteContext';
import { useAppData, useData, type Rec } from '../../app/dataContext';
import { NumberInput } from '../../app/NumberInput';
import { Segmented } from '../../app/Segmented';
import { Button, Page, Problem } from '../../app/ui';
import { formatDay, todayIn } from '../../lib/dates';
import { accessoryRows, dayGrid, liftRows } from '../../lib/planViews';
import {
  addDay,
  copyWeek,
  moveDayWork,
  removeDay,
  removeWeek,
  repeatWeek,
  setDay,
} from '../../lib/planEdit';
import {
  blockSchema,
  BLOCK_TYPES,
  SET_TAGS,
  type Block,
  type Exercise,
  type PlannedDay,
  type Prescription,
} from '../../lib/schemas';
import { lastLogged, prescriptionText, setsText } from '../../lib/today';
import { DaysGrid, LiftsGrid } from './BlockViews';
import { field, newId, STATUS_LABEL, TYPE_LABEL } from './shared';

/** JSON with object keys sorted, so two equal blocks compare equal whatever order keys were set in. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

const TAG_LABEL: Record<Prescription['tag'], string> = {
  'warm-up': 'Warm-up',
  'last-warm-up': 'Last warm-up',
  working: 'Working',
  top: 'Top set',
  overwarm: 'Overwarm single',
  'back-off': 'Back-off',
  attempt: 'Attempt',
};

type View = 'days' | 'lifts' | 'edit';
const VIEWS = [
  ['days', 'Days'],
  ['lifts', 'Lifts'],
  ['edit', 'Edit'],
] as const;

export function BlockPage() {
  const { blockId } = useParams();
  const data = useAppData();
  const [params, setParams] = useSearchParams();
  const view: View = VIEWS.find(([v]) => v === params.get('view'))?.[0] ?? 'days';
  const found = data.blocks.find((b) => b.id === blockId);
  const { athletes, select } = useAthlete();
  const owner = found?.data.athleteId;
  // Opening a block shows its athlete in the name tabs (an archived one has no tab to show).
  // Keyed on the owner only, so a data reload never undoes a tab the user tapped since.
  const ownerShown = owner !== undefined && athletes.some((a) => a.id === owner);
  useEffect(() => {
    if (owner && ownerShown) select(owner);
  }, [owner, ownerShown, select]);
  if (!found) {
    return (
      <Page title="Block">
        <Problem>That block no longer exists.</Problem>
        <Link to="/plan" className="font-semibold text-plate-blue underline underline-offset-4">
          Back to Plan
        </Link>
      </Page>
    );
  }
  const athlete = data.athletes.find((a) => a.id === found.data.athleteId);
  const unit = athlete?.data.unit ?? 'lb';
  const switcher = (
    <Segmented
      label="View"
      options={VIEWS}
      value={view}
      onChange={(v) => {
        setParams(v === 'days' ? {} : { view: v });
      }}
    />
  );
  return view === 'edit' ? (
    <BlockEditor key={found.id} block={found} unit={unit} switcher={switcher} />
  ) : (
    <BlockReader block={found} unit={unit} view={view} switcher={switcher} />
  );
}

/** Days and Lifts: the block read at a glance, nothing to edit. */
function BlockReader({
  block,
  unit,
  view,
  switcher,
}: {
  block: Rec<Block>;
  unit: 'lb' | 'kg';
  view: 'days' | 'lifts';
  switcher: ReactNode;
}) {
  const data = useAppData();
  const { athletes, select } = useAthlete();
  const exercises = useMemo(
    () => new Map(data.exercises.map((e) => [e.id, e.data])),
    [data.exercises],
  );
  const today = todayIn(new Date());
  const grid = useMemo(
    () => dayGrid(block.id, block.data, data.sessions, exercises, unit, today),
    [block, data.sessions, exercises, unit, today],
  );
  const rows = useMemo(
    () => liftRows(block.id, block.data, data.sessions, exercises, unit),
    [block, data.sessions, exercises, unit],
  );
  const accessories = useMemo(
    () => accessoryRows(block.id, block.data, data.sessions, exercises, unit),
    [block, data.sessions, exercises, unit],
  );
  const dated = block.data.days.flatMap((d) => (d.date ? [d.date] : [])).sort();
  const last = dated[dated.length - 1];
  return (
    <Page title={block.data.name || 'Block'}>
      <div className="-mt-4 flex flex-col gap-1">
        <Link
          to="/plan"
          className="font-semibold text-plate-blue underline-offset-4 hover:underline"
        >
          All blocks
        </Link>
        <p className="text-iron-2">
          {TYPE_LABEL[block.data.type]}, {STATUS_LABEL[block.data.status].toLowerCase()},{' '}
          {block.data.weeks} weeks from {formatDay(block.data.startDate)}
          {last ? ` to ${formatDay(last)}` : ''}
        </p>
      </div>
      {switcher}
      {view === 'days' ? (
        <DaysGrid
          weeks={grid.weeks}
          dayNumbers={grid.dayNumbers}
          cells={grid.cells}
          blockId={block.id}
          onOpen={() => {
            // A day opens on Today for this block's athlete, whichever name tab is showing.
            if (athletes.some((a) => a.id === block.data.athleteId)) select(block.data.athleteId);
          }}
        />
      ) : (
        <LiftsGrid rows={rows} accessories={accessories} weeks={grid.weeks} />
      )}
    </Page>
  );
}

function BlockEditor({
  block,
  unit,
  switcher,
}: {
  block: Rec<Block>;
  unit: 'lb' | 'kg';
  switcher: ReactNode;
}) {
  const data = useAppData();
  const { save, remove } = useData();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Block>(block.data);
  const [week, setWeek] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // After a refused save (changed elsewhere), the block as it was when the save was tried. Once
  // the reloaded block arrives, the draft restarts from it so the other change isn't overwritten.
  const [staleFrom, setStaleFrom] = useState<Block | null>(null);
  if (staleFrom && block.data !== staleFrom) {
    setStaleFrom(null);
    setDraft(block.data);
  }
  const exercises = useMemo(
    () => [...data.exercises].sort((a, b) => a.data.name.localeCompare(b.data.name)),
    [data.exercises],
  );
  const names = useMemo(
    () => new Map(data.exercises.map((e) => [e.id, e.data.name])),
    [data.exercises],
  );
  const dirty = canonical(draft) !== canonical(block.data);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const logged = data.sessions.filter((s) => s.data.planned?.blockId === block.id);
  /** The session logged against a planned day, if any. */
  const loggedOn = (week: number, day: number) =>
    logged.find((s) => s.data.planned?.week === week && s.data.planned.day === day)?.id ?? null;
  const ids = { name: useId(), type: useId(), status: useId(), start: useId(), goal: useId() };
  /** What was last logged of an exercise before a day, to plan from ("week 2 day 1: 30 × 12 × 2"). */
  const lastFor = (d: PlannedDay) => (exerciseId: string) => {
    const l = lastLogged(
      data.sessions,
      { id: block.id, athleteId: draft.athleteId, startDate: draft.startDate },
      exerciseId,
      { week: d.week, day: d.day, date: d.date },
    );
    if (!l) return null;
    const when =
      l.week !== null ? `week ${String(l.week)} day ${String(l.day)}` : formatDay(l.date);
    return `Last logged, ${when}: ${setsText(l.sets, unit)}`;
  };

  const change = (next: Block) => {
    setDraft(next);
    setSaved(false);
  };

  async function submit() {
    setError(null);
    const parsed = blockSchema.safeParse(draft);
    if (!parsed.success) {
      setError('Some fields are missing or out of range. Check names, dates and numbers.');
      return;
    }
    setBusy(true);
    try {
      await save('block', block.id, parsed.data);
      setDraft(parsed.data);
      setSaved(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setStaleFrom(block.data);
        setError(`${e.message} The plan now shows the latest version; make your change again.`);
      } else {
        setError(e instanceof ApiError ? e.message : 'Saving failed. Try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  const days = draft.days.filter((d) => d.week === week);
  const weeks = Array.from({ length: draft.weeks }, (_, i) => i + 1);
  const loggedWeeks = new Set(logged.flatMap((x) => (x.data.planned ? [x.data.planned.week] : [])));
  // Removing a week renumbers the ones after it, and sessions point at week numbers.
  const weekLocked = [...loggedWeeks].some((w) => w >= week);
  // Repeating moves the weeks after this one, and sessions point at week numbers.
  const laterLogged = [...loggedWeeks].some((w) => w > week);
  // A day trades its exercises with a neighbour, unless either is logged (its sets followed them).
  const dayMoves = (i: number) => {
    const here = days[i];
    const can = (other: PlannedDay | undefined) =>
      here !== undefined &&
      other !== undefined &&
      editing === null &&
      loggedOn(here.week, here.day) === null &&
      loggedOn(other.week, other.day) === null;
    const go = (by: -1 | 1) => () => {
      if (here) change(moveDayWork(draft, here.week, here.day, by));
    };
    return {
      ...(can(days[i - 1]) ? { up: go(-1) } : {}),
      ...(can(days[i + 1]) ? { down: go(1) } : {}),
    };
  };

  return (
    <Page title={draft.name || 'Block'}>
      <Link
        to="/plan"
        className="-mt-4 font-semibold text-plate-blue underline-offset-4 hover:underline"
      >
        All blocks
      </Link>
      {dirty ? (
        <p className="text-small text-iron-2">Save or undo your changes to switch views.</p>
      ) : (
        switcher
      )}

      <section
        aria-label="Block settings"
        className="flex flex-col gap-3 rounded-lg bg-surface p-4"
      >
        <div>
          <label htmlFor={ids.name} className="font-semibold">
            Name
          </label>
          <input
            id={ids.name}
            className={field}
            maxLength={60}
            value={draft.name}
            onChange={(e) => {
              change({ ...draft, name: e.target.value });
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={ids.type} className="font-semibold">
              Type
            </label>
            <select
              id={ids.type}
              className={field}
              value={draft.type}
              onChange={(e) => {
                const t = BLOCK_TYPES.find((x) => x === e.target.value);
                if (t) change({ ...draft, type: t });
              }}
            >
              {BLOCK_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={ids.status} className="font-semibold">
              Status
            </label>
            <select
              id={ids.status}
              className={field}
              value={draft.status}
              onChange={(e) => {
                const s = (['draft', 'active', 'done'] as const).find((x) => x === e.target.value);
                if (s) change({ ...draft, status: s });
              }}
            >
              <option value="draft">Draft</option>
              <option value="active">Running</option>
              <option value="done">Done</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor={ids.goal} className="font-semibold">
            Goal
          </label>
          <input
            id={ids.goal}
            className={field}
            maxLength={300}
            value={draft.goal ?? ''}
            onChange={(e) => {
              const rest = { ...draft };
              delete rest.goal;
              change(e.target.value ? { ...rest, goal: e.target.value } : rest);
            }}
          />
        </div>
      </section>

      <div role="group" aria-label="Week" className="flex flex-wrap gap-1">
        {weeks.map((w) => (
          <button
            key={w}
            type="button"
            aria-pressed={w === week}
            onClick={() => {
              setWeek(w);
            }}
            className={`min-h-11 min-w-11 rounded-md border px-3 ${w === week ? 'border-iron bg-iron font-semibold text-on-iron' : 'border-hairline bg-surface'}`}
          >
            Week {w}
          </button>
        ))}
      </div>

      {days.map((d, i) => (
        <DayCard
          key={`${String(d.week)}-${String(d.day)}`}
          day={d}
          unit={unit}
          names={names}
          exercises={exercises}
          lastFor={lastFor(d)}
          onChange={(next) => {
            change(setDay(draft, next));
          }}
          editing={editing}
          setEditing={setEditing}
          blockId={block.id}
          loggedId={loggedOn(d.week, d.day)}
          dirty={dirty}
          onRemove={() => {
            change(removeDay(draft, d.week, d.day));
          }}
          onMove={dayMoves(i)}
        />
      ))}
      {days.length === 0 && <p className="text-iron-2">No days in week {week} yet.</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          kind="quiet"
          onClick={() => {
            change(addDay(draft, week));
          }}
        >
          Add a day to week {week}
        </Button>
        <Button
          kind="quiet"
          onClick={() => {
            change({ ...draft, weeks: Math.min(20, draft.weeks + 1) });
            setWeek(Math.min(20, draft.weeks + 1));
          }}
        >
          Add a week
        </Button>
        <Button
          kind="quiet"
          disabled={laterLogged || editing !== null || draft.weeks >= 20}
          onClick={() => {
            change(repeatWeek(draft, week, newId));
            setWeek(week + 1);
          }}
        >
          Repeat week {week}
        </Button>
        {draft.weeks > 1 && (
          <Button
            kind="subtle"
            disabled={weekLocked || editing !== null}
            onClick={() => {
              change(removeWeek(draft, week));
              setWeek(Math.min(week, draft.weeks - 1));
            }}
          >
            Remove week {week}
          </Button>
        )}
      </div>
      {laterLogged ? (
        <p className="text-small text-iron-2">
          Week {week} can’t be repeated or removed: a later week has logged sessions.
        </p>
      ) : (
        draft.weeks > 1 &&
        weekLocked && (
          <p className="text-small text-iron-2">
            Week {week} can’t be removed: it has logged sessions.
          </p>
        )
      )}
      <p className="text-small text-iron-2">
        Repeat puts a copy of week {week} right after it, same loads and reps, and moves the later
        weeks back a week.
      </p>

      <CopyWeekForm
        key={week}
        weeks={draft.weeks}
        loggedWeeks={loggedWeeks}
        from={week}
        unit={unit}
        onCopy={(to, step) => {
          change(copyWeek(draft, week, to, step, newId));
          setWeek(to);
        }}
      />

      <div role="alert">{error && <Problem>{error}</Problem>}</div>
      <div role="status" aria-live="polite" className="empty:sr-only">
        {saved && !dirty && <p className="text-plate-green">Saved.</p>}
        {dirty && <p className="text-iron-2">Unsaved changes.</p>}
        {editing !== null && <p className="text-iron-2">Finish the open exercise to save.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !dirty || editing !== null} onClick={() => void submit()}>
          {busy ? 'Saving…' : 'Save block'}
        </Button>
        <Button
          kind="quiet"
          disabled={busy || !dirty}
          onClick={() => {
            setDraft(block.data);
            setEditing(null);
            setWeek((w) => Math.min(w, block.data.weeks));
          }}
        >
          Undo changes
        </Button>
        {!confirmDelete && (
          <Button
            kind="subtle"
            disabled={busy}
            onClick={() => {
              setConfirmDelete(true);
            }}
          >
            Delete block
          </Button>
        )}
      </div>
      {confirmDelete && (
        <div className="flex flex-col gap-2 rounded-lg border border-plate-red p-4">
          <p>
            Delete {block.data.name} for good?
            {logged.length > 0
              ? ` ${String(logged.length)} logged session${logged.length === 1 ? '' : 's'} keep their sets but lose their link to this plan.`
              : ''}
          </p>
          <div className="flex gap-2">
            <Button
              disabled={busy}
              onClick={() => {
                setBusy(true);
                remove('block', block.id).then(
                  () => navigate('/plan'),
                  (e: unknown) => {
                    setError(e instanceof ApiError ? e.message : 'Deleting failed. Try again.');
                    setBusy(false);
                  },
                );
              }}
            >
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

function DayCard({
  day,
  unit,
  names,
  exercises,
  lastFor,
  onChange,
  onRemove,
  editing: openForm,
  setEditing: setOpenForm,
  blockId,
  loggedId,
  dirty,
  onMove,
}: {
  day: PlannedDay;
  unit: 'lb' | 'kg';
  names: Map<string, string>;
  exercises: Rec<Exercise>[];
  /** The last logged sets of an exercise before this day, as text, or null. */
  lastFor: (exerciseId: string) => string | null;
  onChange: (day: PlannedDay) => void;
  onRemove: () => void;
  /** The one open exercise form in the whole block (`week-day:id`), or null. */
  editing: string | null;
  setEditing: (key: string | null) => void;
  blockId: string;
  /** The session logged against this day: the day stays (sessions point at its number). */
  loggedId: string | null;
  /** The plan has unsaved changes, which leaving for Log would lose. */
  dirty: boolean;
  /** Trade this day's exercises with the day before or after; absent where it can't move. */
  onMove: { up?: () => void; down?: () => void };
}) {
  const logged = loggedId !== null;
  const headingId = useId();
  const dateId = useId();
  const prefix = `${String(day.week)}-${String(day.day)}:`;
  const editing = openForm?.startsWith(prefix) ? openForm.slice(prefix.length) : null;
  const setEditing = (id: string | null) => {
    setOpenForm(id === null ? null : prefix + id);
  };
  const move = (i: number, by: -1 | 1) => {
    const items = [...day.items];
    const [item] = items.splice(i, 1);
    if (!item) return;
    items.splice(i + by, 0, item);
    onChange({ ...day, items });
  };
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-lg bg-surface p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id={headingId} className="text-lead font-semibold">
          Day {day.day}
          {day.date ? (
            <span className="font-normal text-iron-2"> · {formatDay(day.date)}</span>
          ) : null}
        </h2>
        <div className="flex items-end gap-2">
          {onMove.up && (
            <Button kind="quiet" aria-label={`Move day ${String(day.day)} up`} onClick={onMove.up}>
              ↑
            </Button>
          )}
          {onMove.down && (
            <Button
              kind="quiet"
              aria-label={`Move day ${String(day.day)} down`}
              onClick={onMove.down}
            >
              ↓
            </Button>
          )}
          <div>
            <label htmlFor={dateId} className="sr-only">
              Date of day {day.day}
            </label>
            <input
              id={dateId}
              type="date"
              className={`${field} mt-0 w-auto`}
              value={day.date ?? ''}
              onChange={(e) => {
                const rest = { ...day };
                delete rest.date;
                onChange(e.target.value ? { ...rest, date: e.target.value } : rest);
              }}
            />
          </div>
          {!logged && (
            <Button kind="subtle" onClick={onRemove}>
              Remove day
            </Button>
          )}
        </div>
      </div>
      {dirty ? (
        <p className="text-small text-iron-2">Save the plan to log this day.</p>
      ) : (
        <p>
          <Link
            className="-mx-2 inline-flex min-h-11 items-center px-2 font-semibold text-plate-blue"
            to={
              loggedId
                ? `/log?session=${loggedId}`
                : `/log?date=${day.date ?? todayIn(new Date())}&block=${blockId}&week=${String(day.week)}&day=${String(day.day)}`
            }
          >
            {loggedId ? `Edit day ${String(day.day)}’s sets` : `Log day ${String(day.day)}`}
          </Link>
        </p>
      )}
      <ol className="flex flex-col divide-y divide-hairline">
        {day.items.map((p, i) => (
          <li key={p.id} className="py-2">
            {editing === p.id ? (
              <PrescriptionForm
                initial={p}
                unit={unit}
                exercises={exercises}
                lastFor={lastFor}
                onDone={(next) => {
                  if (next)
                    onChange({ ...day, items: day.items.map((x) => (x.id === p.id ? next : x)) });
                  setEditing(null);
                }}
              />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{names.get(p.exerciseId) ?? 'Unknown exercise'}</p>
                  <p className="scoreboard">{prescriptionText(p)}</p>
                  {p.note && <p className="text-small text-iron-2">{p.note}</p>}
                  <LastLogged text={lastFor(p.exerciseId)} />
                </div>
                <div className="flex gap-1">
                  {i > 0 && (
                    <Button
                      kind="quiet"
                      aria-label={`Move ${names.get(p.exerciseId) ?? 'exercise'} up`}
                      onClick={() => {
                        move(i, -1);
                      }}
                    >
                      ↑
                    </Button>
                  )}
                  {i < day.items.length - 1 && (
                    <Button
                      kind="quiet"
                      aria-label={`Move ${names.get(p.exerciseId) ?? 'exercise'} down`}
                      onClick={() => {
                        move(i, 1);
                      }}
                    >
                      ↓
                    </Button>
                  )}
                  <Button
                    kind="quiet"
                    disabled={openForm !== null}
                    onClick={() => {
                      setEditing(p.id);
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    kind="subtle"
                    onClick={() => {
                      onChange({ ...day, items: day.items.filter((x) => x.id !== p.id) });
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
      {editing === 'new' ? (
        <PrescriptionForm
          initial={null}
          unit={unit}
          exercises={exercises}
          lastFor={lastFor}
          onDone={(next) => {
            if (next) onChange({ ...day, items: [...day.items, next] });
            setEditing(null);
          }}
        />
      ) : (
        <div>
          <Button
            kind="quiet"
            disabled={openForm !== null}
            onClick={() => {
              setEditing('new');
            }}
          >
            Add exercise
          </Button>
        </div>
      )}
    </section>
  );
}

/** The last logged sets, shown while planning so the next week can be set from them. */
function LastLogged({ text }: { text: string | null }) {
  return text ? <p className="text-small text-iron-2 tabular">{text}</p> : null;
}

function PrescriptionForm({
  initial,
  unit,
  exercises,
  lastFor,
  onDone,
}: {
  initial: Prescription | null;
  unit: 'lb' | 'kg';
  exercises: Rec<Exercise>[];
  lastFor: (exerciseId: string) => string | null;
  onDone: (p: Prescription | null) => void;
}) {
  const ids = {
    ex: useId(),
    sets: useId(),
    repsKind: useId(),
    reps: useId(),
    max: useId(),
    loadKind: useId(),
    load: useId(),
    unit: useId(),
    rpeMin: useId(),
    rpeMax: useId(),
    tag: useId(),
    note: useId(),
  };
  const [exerciseId, setExerciseId] = useState(initial?.exerciseId ?? '');
  const [sets, setSets] = useState<number | null>(initial?.sets ?? 3);
  const [repsKind, setRepsKind] = useState<Prescription['reps']['kind']>(
    initial?.reps.kind ?? 'fixed',
  );
  const [repsMin, setRepsMin] = useState<number | null>(
    initial?.reps.kind === 'fixed'
      ? initial.reps.n
      : initial?.reps.kind === 'range'
        ? initial.reps.min
        : initial?.reps.kind === 'perSet'
          ? (initial.reps.each[0] ?? 5)
          : 5,
  );
  const [repsMax, setRepsMax] = useState<number | null>(
    initial?.reps.kind === 'range' ? initial.reps.max : null,
  );
  // Reps for each set; boxes past the end of the list start at the last one typed.
  const [each, setEach] = useState<(number | null)[]>(
    initial?.reps.kind === 'perSet' ? initial.reps.each : [],
  );
  const setCount = sets !== null && sets >= 1 && sets <= 30 ? sets : 0;
  const eachShown = Array.from({ length: setCount }, (_, i) =>
    i < each.length ? (each[i] ?? null) : (each[each.length - 1] ?? repsMin),
  );
  const [loadKind, setLoadKind] = useState<Prescription['load']['kind']>(
    initial?.load.kind ?? 'weight',
  );
  const [load, setLoad] = useState<number | null>(
    initial?.load.kind === 'weight'
      ? initial.load.weight.value
      : initial?.load.kind === 'percent'
        ? initial.load.percent
        : null,
  );
  const [loadUnit, setLoadUnit] = useState<'lb' | 'kg'>(
    initial?.load.kind === 'weight'
      ? initial.load.weight.unit
      : initial?.load.kind === 'perSet'
        ? initial.load.unit
        : unit,
  );
  // A weight for each set; boxes past the end of the list start at the last one typed.
  const [loadEach, setLoadEach] = useState<(number | null)[]>(
    initial?.load.kind === 'perSet' ? initial.load.each : [],
  );
  const loadEachShown = Array.from({ length: setCount }, (_, i) =>
    i < loadEach.length ? (loadEach[i] ?? null) : (loadEach[loadEach.length - 1] ?? load),
  );
  const [rpeMin, setRpeMin] = useState<number | null>(initial?.rpe?.min ?? null);
  const [rpeMax, setRpeMax] = useState<number | null>(initial?.rpe?.max ?? null);
  const [tag, setTag] = useState<Prescription['tag']>(initial?.tag ?? 'working');
  const [note, setNote] = useState(initial?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const rpeChoices = Array.from({ length: 21 }, (_, i) => i / 2);

  function done() {
    setError(null);
    if (!exerciseId) {
      setError('Choose an exercise.');
      return;
    }
    if (!sets || sets > 30) {
      setError('Sets must be 1–30.');
      return;
    }
    if (repsKind === 'perSet' && !eachShown.every((r) => r !== null && r >= 1 && r <= 100)) {
      setError('Give every set 1–100 reps.');
      return;
    }
    const reps: Prescription['reps'] =
      repsKind === 'amrap'
        ? { kind: 'amrap' }
        : repsKind === 'range'
          ? { kind: 'range', min: repsMin ?? 0, max: repsMax ?? 0 }
          : repsKind === 'perSet'
            ? { kind: 'perSet', each: eachShown.map((r) => r ?? 0) }
            : { kind: 'fixed', n: repsMin ?? 0 };
    if (
      reps.kind !== 'amrap' &&
      ((reps.kind === 'fixed' && reps.n < 1) ||
        (reps.kind === 'range' && !(reps.min >= 1 && reps.max > reps.min)))
    ) {
      setError('Reps must be at least 1 (a range needs a higher top).');
      return;
    }
    if (loadKind === 'perSet' && !loadEachShown.every((w) => w !== null && w >= 0 && w <= 2000)) {
      setError('Give every set a weight (0–2000).');
      return;
    }
    const loadValue: Prescription['load'] =
      loadKind === 'open'
        ? { kind: 'open' }
        : loadKind === 'percent'
          ? { kind: 'percent', percent: load ?? 0 }
          : loadKind === 'perSet'
            ? { kind: 'perSet', unit: loadUnit, each: loadEachShown.map((w) => w ?? 0) }
            : { kind: 'weight', weight: { value: load ?? 0, unit: loadUnit } };
    if ((loadKind === 'weight' || loadKind === 'percent') && load === null) {
      setError('Enter a load, or choose “Work up”.');
      return;
    }
    if (rpeMin === null && rpeMax !== null) {
      setError('Choose “RPE from” too, or clear “RPE to”.');
      return;
    }
    if (rpeMin !== null && rpeMax !== null && rpeMax < rpeMin) {
      setError('“RPE to” can’t be lower than “RPE from”.');
      return;
    }
    const p: Prescription = {
      id: initial?.id ?? newId(),
      exerciseId,
      sets,
      reps,
      load: loadValue,
      tag,
      ...(rpeMin !== null ? { rpe: { min: rpeMin, max: rpeMax ?? rpeMin } } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    onDone(p);
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-iron p-3">
      <div>
        <label htmlFor={ids.ex} className="font-semibold">
          Exercise
        </label>
        <select
          id={ids.ex}
          className={field}
          value={exerciseId}
          onChange={(e) => {
            setExerciseId(e.target.value);
          }}
        >
          <option value="">Choose…</option>
          {exercises.map((e) => (
            <option key={e.id} value={e.id}>
              {e.data.name}
            </option>
          ))}
        </select>
        {exerciseId && <LastLogged text={lastFor(exerciseId)} />}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label htmlFor={ids.sets} className="font-semibold">
            Sets
          </label>
          <NumberInput id={ids.sets} integer className={field} value={sets} onValue={setSets} />
        </div>
        <div>
          <label htmlFor={ids.repsKind} className="font-semibold">
            Reps as
          </label>
          <select
            id={ids.repsKind}
            className={field}
            value={repsKind}
            onChange={(e) => {
              const k = (['fixed', 'range', 'amrap', 'perSet'] as const).find(
                (x) => x === e.target.value,
              );
              if (k) setRepsKind(k);
            }}
          >
            <option value="fixed">Number</option>
            <option value="range">Range</option>
            <option value="amrap">AMRAP</option>
            <option value="perSet">Per set</option>
          </select>
        </div>
        {(repsKind === 'fixed' || repsKind === 'range') && (
          <div>
            <label htmlFor={ids.reps} className="font-semibold">
              {repsKind === 'range' ? 'From' : 'Reps'}
            </label>
            <NumberInput
              id={ids.reps}
              integer
              className={field}
              value={repsMin}
              onValue={setRepsMin}
            />
          </div>
        )}
      </div>
      {repsKind === 'range' && (
        <div className="w-1/3">
          <label htmlFor={ids.max} className="font-semibold">
            To
          </label>
          <NumberInput
            id={ids.max}
            integer
            className={field}
            value={repsMax}
            onValue={setRepsMax}
          />
        </div>
      )}
      {repsKind === 'perSet' && (
        <fieldset>
          <legend className="font-semibold">Reps per set</legend>
          {setCount === 0 ? (
            <p className="text-small text-iron-2">Enter 1–30 sets first.</p>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {eachShown.map((r, i) => (
                <div key={i}>
                  <label htmlFor={`${ids.reps}-${String(i)}`} className="text-small">
                    Set {i + 1}
                  </label>
                  <NumberInput
                    id={`${ids.reps}-${String(i)}`}
                    integer
                    className={field}
                    value={r}
                    onValue={(v) => {
                      setEach(eachShown.map((x, j) => (j === i ? v : x)));
                    }}
                  />
                </div>
              ))}
            </div>
          )}
        </fieldset>
      )}
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label htmlFor={ids.loadKind} className="font-semibold">
            Load as
          </label>
          <select
            id={ids.loadKind}
            className={field}
            value={loadKind}
            onChange={(e) => {
              const k = (['weight', 'percent', 'open', 'perSet'] as const).find(
                (x) => x === e.target.value,
              );
              if (k) setLoadKind(k);
            }}
          >
            <option value="weight">Weight</option>
            <option value="percent">% of e1RM</option>
            <option value="open">Work up</option>
            <option value="perSet">Per set</option>
          </select>
        </div>
        {(loadKind === 'weight' || loadKind === 'percent') && (
          <div>
            <label htmlFor={ids.load} className="font-semibold">
              {loadKind === 'percent' ? 'Percent' : 'Load'}
            </label>
            <NumberInput id={ids.load} className={field} value={load} onValue={setLoad} />
          </div>
        )}
        {(loadKind === 'weight' || loadKind === 'perSet') && (
          <div>
            <label htmlFor={ids.unit} className="font-semibold">
              Unit
            </label>
            <select
              id={ids.unit}
              className={field}
              value={loadUnit}
              onChange={(e) => {
                setLoadUnit(e.target.value === 'kg' ? 'kg' : 'lb');
              }}
            >
              <option value="lb">lb</option>
              <option value="kg">kg</option>
            </select>
          </div>
        )}
      </div>
      {loadKind === 'perSet' && (
        <fieldset>
          <legend className="font-semibold">Weight per set</legend>
          {setCount === 0 ? (
            <p className="text-small text-iron-2">Enter 1–30 sets first.</p>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {loadEachShown.map((w, i) => (
                <div key={i}>
                  <label htmlFor={`${ids.load}-${String(i)}`} className="text-small">
                    Set {i + 1}
                  </label>
                  <NumberInput
                    id={`${ids.load}-${String(i)}`}
                    className={field}
                    value={w}
                    onValue={(v) => {
                      setLoadEach(loadEachShown.map((x, j) => (j === i ? v : x)));
                    }}
                  />
                </div>
              ))}
            </div>
          )}
        </fieldset>
      )}
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label htmlFor={ids.rpeMin} className="font-semibold">
            RPE from
          </label>
          <select
            id={ids.rpeMin}
            className={field}
            value={rpeMin ?? ''}
            onChange={(e) => {
              setRpeMin(e.target.value === '' ? null : Number(e.target.value));
            }}
          >
            <option value="">—</option>
            {rpeChoices.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={ids.rpeMax} className="font-semibold">
            RPE to
          </label>
          <select
            id={ids.rpeMax}
            className={field}
            value={rpeMax ?? ''}
            onChange={(e) => {
              setRpeMax(e.target.value === '' ? null : Number(e.target.value));
            }}
          >
            <option value="">—</option>
            {rpeChoices.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={ids.tag} className="font-semibold">
            Kind
          </label>
          <select
            id={ids.tag}
            className={field}
            value={tag}
            onChange={(e) => {
              const t = SET_TAGS.find((x) => x === e.target.value);
              if (t) setTag(t);
            }}
          >
            {SET_TAGS.map((t) => (
              <option key={t} value={t}>
                {TAG_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor={ids.note} className="font-semibold">
          Note
        </label>
        <input
          id={ids.note}
          className={field}
          maxLength={300}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
      </div>
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
      <div className="flex gap-2">
        <Button onClick={done}>{initial ? 'Done' : 'Add'}</Button>
        <Button
          kind="quiet"
          onClick={() => {
            onDone(null);
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}

function CopyWeekForm({
  weeks,
  loggedWeeks,
  from,
  unit,
  onCopy,
}: {
  weeks: number;
  /** Weeks with a logged session: copying over them would cut sets off what they followed. */
  loggedWeeks: Set<number>;
  from: number;
  unit: 'lb' | 'kg';
  onCopy: (
    to: number,
    step: { load: { value: number; unit: 'lb' | 'kg' } | null; reps: number },
  ) => void;
}) {
  const ids = { to: useId(), load: useId(), reps: useId() };
  const [to, setTo] = useState<number | null>(Math.min(20, from + 1));
  const [loadStep, setLoadStep] = useState<number | null>(unit === 'kg' ? 2.5 : 5);
  const [repStep, setRepStep] = useState<number | null>(0);
  return (
    <section aria-label="Copy a week" className="flex flex-col gap-3 rounded-lg bg-surface p-4">
      <h2 className="text-lead font-semibold">Copy week {from} with progression</h2>
      <p className="text-small text-iron-2">
        Replaces the target week. New load = planned load + the step (in each load’s own unit).
      </p>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label htmlFor={ids.to} className="font-semibold">
            To week
          </label>
          <NumberInput id={ids.to} integer className={field} value={to} onValue={setTo} />
        </div>
        <div>
          <label htmlFor={ids.load} className="font-semibold">
            + Load ({unit})
          </label>
          <NumberInput id={ids.load} className={field} value={loadStep} onValue={setLoadStep} />
        </div>
        <div>
          <label htmlFor={ids.reps} className="font-semibold">
            + Reps
          </label>
          <NumberInput
            id={ids.reps}
            integer
            className={field}
            value={repStep}
            onValue={setRepStep}
          />
        </div>
      </div>
      <div>
        <Button
          kind="quiet"
          className="border border-hairline"
          disabled={!to || to === from || to > 20 || to < 1 || loggedWeeks.has(to)}
          onClick={() => {
            if (!to) return;
            onCopy(to, { load: loadStep ? { value: loadStep, unit } : null, reps: repStep ?? 0 });
          }}
        >
          Copy to week {to ?? '…'}
        </Button>
      </div>
      {to !== null && to > weeks && (
        <p className="text-small text-iron-2">The block grows to {to} weeks.</p>
      )}
      {to !== null && loggedWeeks.has(to) && (
        <p className="text-small text-iron-2">
          Week {to} has logged sessions, so it can’t be replaced. Edit its days instead.
        </p>
      )}
    </section>
  );
}
