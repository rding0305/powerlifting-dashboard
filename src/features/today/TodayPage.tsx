/**
 * Today: one day at a time (today unless `?day=` says otherwise). Arrows and the week strip move
 * between days; the planned session (with what was logged, or last time), the log button and the
 * daily log all follow the chosen day. The day's plan can be changed here, for that day only.
 */
import { Fragment, useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAthlete } from '../../app/athleteContext';
import { useAppData, useData } from '../../app/dataContext';
import { Segmented } from '../../app/Segmented';
import { Button, Page, Problem } from '../../app/ui';
import { formatDay, isIsoDate, todayIn } from '../../lib/dates';
import { addDays } from '../../lib/days';
import { backupAge, daysAgo } from '../../lib/status';
import { moveDay, skipDay, swapExercise, swapTargets, type SwapScope } from '../../lib/planEdit';
import {
  SKIP_REASONS,
  type Exercise,
  type LoggedSet,
  type Prescription,
  type Session,
  type Skip,
  type SkipReason,
} from '../../lib/schemas';
import type { Unit } from '../../lib/commonSchemas';
import {
  lastTime,
  loggedFor,
  nextPlanned,
  plannedOn,
  prescriptionText,
  setLines,
  setsText,
  SKIP_LABEL,
  weekStrip,
  type DayStatus,
  type PlannedRef,
  type Rec,
} from '../../lib/today';
import { DailyLogCard } from './DailyLogCard';
import { DayPlanEditor } from './DayPlanEditor';
import { saveError } from './shared';

const primaryLink =
  'inline-flex min-h-11 items-center rounded-md bg-iron px-4 font-semibold text-on-iron';
const quietLink = 'inline-flex min-h-11 items-center px-2 font-semibold text-plate-blue';

export function TodayPage() {
  const { selected } = useAthlete();
  const data = useAppData();
  const [params, setParams] = useSearchParams();
  const today = todayIn(new Date());
  const asked = params.get('day');
  const day = asked && isIsoDate(asked) ? asked : today;
  const go = (d: string) => {
    setParams(d === today ? {} : { day: d });
  };
  if (!selected) {
    return (
      <Page title="Today">
        <p className="text-iron-2">
          Add an athlete in{' '}
          <Link to="/more" className="font-semibold text-plate-blue underline underline-offset-4">
            More
          </Link>{' '}
          to start.
        </p>
      </Page>
    );
  }
  const unit = selected.data.unit;
  const exercises = new Map(data.exercises.map((e) => [e.id, e.data] as [string, Exercise]));
  // Past days can belong to finished blocks; today and later follow the open ones.
  const ref = plannedOn(data.blocks, selected.id, day, { includeDone: day < today });
  const next = ref ? null : nextPlanned(data.blocks, selected.id, day);
  const logged = ref ? loggedFor(data.sessions, ref) : null;
  const unplanned = data.sessions.filter(
    (s) => s.data.athleteId === selected.id && s.data.date === day && !s.data.planned,
  );
  const isToday = day === today;

  return (
    <Page title="Today">
      <div className="-mt-4 flex flex-col gap-2">
        <DateBar day={day} today={today} go={go} />
        <WeekStrip
          days={weekStrip(data.blocks, data.sessions, selected.id, day, today)}
          day={day}
          today={today}
          go={go}
        />
      </div>
      {isToday && <AppHealth />}
      {ref ? (
        <PlannedDayCard
          // Each planned day starts with its own Move and Skip forms closed.
          key={`${ref.blockId}:${String(ref.day.week)}:${String(ref.day.day)}`}
          refDay={ref}
          athleteId={selected.id}
          day={day}
          exercises={exercises}
          unit={unit}
          logged={logged}
          sessions={data.sessions}
          onMoved={go}
        />
      ) : (
        <section className="flex flex-col gap-3" aria-label="No session planned">
          <p>{isToday ? 'No session planned today.' : 'No session planned on this day.'}</p>
          {next?.day.date && (
            <p className="text-iron-2">
              Next: {formatDay(next.day.date)}, {next.block.name} week {next.day.week} day{' '}
              {next.day.day}.
            </p>
          )}
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        {unplanned.map((s) => (
          <Link key={s.id} to={`/log?session=${s.id}`} className={quietLink}>
            {isToday ? 'Edit today’s extra session' : 'Edit this day’s extra session'}
          </Link>
        ))}
        <Link to={`/log?date=${day}`} className={quietLink}>
          Log an unplanned session
        </Link>
      </div>
      <DailyLogCard athleteId={selected.id} unit={unit} date={day} />
    </Page>
  );
}

/** "Today", "Yesterday", "Tomorrow", "3 days ago" or "In 4 days". */
function relative(day: string, today: string): string {
  const n = Math.round(
    (Date.parse(`${day}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000,
  );
  if (n === 0) return 'Today';
  if (n === -1) return 'Yesterday';
  if (n === 1) return 'Tomorrow';
  return n < 0 ? `${String(-n)} days ago` : `In ${String(n)} days`;
}

const arrow =
  'inline-flex size-11 items-center justify-center rounded-md text-lead text-iron hover:bg-surface';

function DateBar({ day, today, go }: { day: string; today: string; go: (d: string) => void }) {
  return (
    <div className="-mx-2 grid grid-cols-[2.75rem_1fr_2.75rem] items-center">
      <button
        type="button"
        className={arrow}
        aria-label="Previous day"
        onClick={() => {
          go(addDays(day, -1));
        }}
      >
        ‹
      </button>
      <div className="text-center" aria-live="polite">
        <p className="scoreboard text-lead font-semibold">{formatDay(day)}</p>
        <p className="text-small text-iron-2">
          {relative(day, today)}
          {day !== today && (
            <>
              {' · '}
              <button
                type="button"
                className="min-h-11 font-semibold text-plate-blue underline underline-offset-4"
                onClick={() => {
                  go(today);
                }}
              >
                Back to today
              </button>
            </>
          )}
        </p>
      </div>
      <button
        type="button"
        className={arrow}
        aria-label="Next day"
        onClick={() => {
          go(addDays(day, 1));
        }}
      >
        ›
      </button>
    </div>
  );
}

const STATUS_LABEL: Record<DayStatus, string> = {
  done: 'logged',
  skipped: 'skipped',
  missed: 'missed',
  planned: 'planned',
  rest: 'nothing planned',
};
const DOT: Record<DayStatus, string> = {
  done: 'bg-plate-green',
  skipped: 'bg-iron-2',
  missed: 'bg-plate-red',
  planned: 'border border-current',
  rest: '',
};
const weekday = (date: string) =>
  new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );

function WeekStrip({
  days,
  day,
  today,
  go,
}: {
  days: { date: string; status: DayStatus }[];
  day: string;
  today: string;
  go: (d: string) => void;
}) {
  return (
    <div role="group" aria-label="This week" className="grid grid-cols-7 gap-1">
      {days.map((d) => {
        const on = d.date === day;
        const num = String(Number(d.date.slice(8)));
        return (
          <button
            key={d.date}
            type="button"
            aria-pressed={on}
            aria-label={`${weekday(d.date)} ${num}, ${STATUS_LABEL[d.status]}${d.date === today ? ', today' : ''}`}
            className={`flex min-h-14 flex-col items-center justify-center rounded-md text-small ${on ? 'bg-iron text-on-iron' : 'text-iron-2 hover:bg-surface'}`}
            onClick={() => {
              go(d.date);
            }}
          >
            <span aria-hidden="true">{weekday(d.date)}</span>
            <span
              aria-hidden="true"
              className={`scoreboard font-semibold ${on ? '' : 'text-iron'} ${d.date === today ? 'underline decoration-2 underline-offset-4' : ''}`}
            >
              {num}
            </span>
            <span aria-hidden="true" className={`mt-1 size-1.5 rounded-full ${DOT[d.status]}`} />
          </button>
        );
      })}
    </div>
  );
}

/** A quiet line when the backup is old or the server had problems this week; nothing otherwise. */
function AppHealth() {
  const { status } = useAppData();
  const age = backupAge(status.lastBackupAt, new Date());
  const problems = status.problems.length;
  if (!age.due && problems === 0) return null;
  const link = 'font-semibold text-plate-blue underline underline-offset-4';
  return (
    <section aria-label="App health" className="flex flex-col gap-1 text-iron-2">
      {age.due && (
        <p>
          {age.days === null
            ? 'No backup downloaded yet. '
            : `Last backup was ${daysAgo(age.days)}. `}
          <Link to="/more" className={link}>
            Download one in More
          </Link>
          .
        </p>
      )}
      {problems > 0 && (
        <p>
          The server hit {problems === 1 ? 'a problem' : `${String(problems)} problems`} in the last
          7 days.{' '}
          <Link to="/more" className={link}>
            See More
          </Link>
          .
        </p>
      )}
    </section>
  );
}

/** What was done, one line per load ("3 × 4 @ 145 · RPE 8"), read like the plan. */
function Done({ sets, unit }: { sets: readonly LoggedSet[]; unit: Unit }) {
  return (
    <span className="flex flex-col text-lead">
      {setLines(sets, unit).map((line, i) => (
        <span key={i} className="scoreboard">
          {line}
        </span>
      ))}
    </span>
  );
}

function PlannedDayCard({
  refDay,
  athleteId,
  day: date,
  exercises,
  unit,
  logged,
  sessions,
  onMoved,
}: {
  refDay: PlannedRef;
  athleteId: string;
  day: string;
  exercises: Map<string, Exercise>;
  unit: 'lb' | 'kg';
  logged: Rec<Session> | null;
  sessions: Parameters<typeof lastTime>[0];
  /** Shows the day's new date after a move. */
  onMoved: (date: string) => void;
}) {
  const { block, day } = refDay;
  // Changing this day's plan takes the place of the list and its buttons until saved or cancelled.
  const [planOpen, setPlanOpen] = useState(false);
  // A swap whose plan line now names the same exercise (the plan was fixed) follows the plan.
  const done = (p: Prescription) =>
    logged?.data.entries
      .filter(
        (e) => e.prescriptionId === p.id || (e.replaces === p.id && e.exerciseId === p.exerciseId),
      )
      .flatMap((e) => e.sets) ?? [];
  /** Entries done instead of a plan line (swapped in Log). */
  const swapsFor = (p: Prescription) =>
    logged?.data.entries.filter(
      (e) => e.replaces === p.id && e.exerciseId !== p.exerciseId && e.sets.length > 0,
    ) ?? [];
  // Exercises logged that the plan doesn't have (added in Log, or whose plan row is gone).
  const plannedIds = new Set(day.items.map((p) => p.id));
  const added = (logged?.data.entries ?? []).filter(
    (e) =>
      e.sets.length > 0 &&
      (e.prescriptionId === undefined || !plannedIds.has(e.prescriptionId)) &&
      (e.replaces === undefined || !plannedIds.has(e.replaces)),
  );
  return (
    <section aria-labelledby="planned-heading" className="flex flex-col gap-3">
      <div>
        <h2 id="planned-heading" className="text-lead font-semibold">
          {block.name}, week {day.week} day {day.day}
        </h2>
        {logged && <p className="text-plate-green">Logged.</p>}
        {!logged && day.skipped && (
          <p className="text-iron-2">
            Skipped: {SKIP_LABEL[day.skipped.reason]}
            {day.skipped.note ? `. ${day.skipped.note}` : '.'}
          </p>
        )}
      </div>
      {planOpen && (
        <DayPlanEditor
          refDay={refDay}
          unit={unit}
          onClose={() => {
            setPlanOpen(false);
          }}
        />
      )}
      <ol className="divide-y divide-hairline rounded-lg bg-surface" hidden={planOpen}>
        {day.items.map((p) => {
          const last = lastTime(sessions, athleteId, p.exerciseId, date);
          const sets = done(p);
          const swaps = logged ? swapsFor(p) : [];
          const swapRows = swaps.map((e, i) => (
            <li key={`${p.id}-swap-${String(i)}`} className="flex flex-col gap-0.5 px-4 py-3">
              <span className="font-semibold">
                {exercises.get(e.exerciseId)?.name ?? 'Unknown exercise'}
              </span>
              <Done sets={e.sets} unit={unit} />
              <span className="text-small text-iron-2">
                Instead of {exercises.get(p.exerciseId)?.name ?? 'the planned exercise'} (
                {prescriptionText(p)})
              </span>
              {i === 0 && logged && sets.length === 0 && (
                <SwapPlanControl
                  refDay={refDay}
                  session={logged}
                  line={p}
                  to={e.exerciseId}
                  toName={exercises.get(e.exerciseId)?.name ?? 'the new exercise'}
                  planName={exercises.get(p.exerciseId)?.name ?? 'another exercise'}
                  sessions={sessions}
                />
              )}
            </li>
          ));
          // Swapped and the planned exercise not done: the swap takes its place.
          if (swaps.length > 0 && sets.length === 0) {
            return <Fragment key={p.id}>{swapRows}</Fragment>;
          }
          return (
            <Fragment key={p.id}>
              <li className="flex flex-col gap-0.5 px-4 py-3">
                <span className="font-semibold">
                  {exercises.get(p.exerciseId)?.name ?? 'Unknown exercise'}
                </span>
                {logged && sets.length > 0 ? (
                  // What was done leads; the plan it followed sits under it.
                  <>
                    <Done sets={sets} unit={unit} />
                    <span className="text-small text-iron-2">Planned: {prescriptionText(p)}</span>
                  </>
                ) : (
                  <span className="scoreboard text-lead">{prescriptionText(p)}</span>
                )}
                {p.note && <span className="text-small text-iron-2">{p.note}</span>}
                {logged ? (
                  sets.length === 0 && <span className="text-small text-iron-2">Not logged</span>
                ) : (
                  <span className="text-small text-iron-2">
                    {last ? `Last time: ${setsText(last.sets, unit)}` : 'No earlier sets'}
                  </span>
                )}
              </li>
              {swapRows}
            </Fragment>
          );
        })}
        {added.map((e, i) => (
          <li key={`added-${String(i)}`} className="flex flex-col gap-0.5 px-4 py-3">
            <span className="font-semibold">
              {exercises.get(e.exerciseId)?.name ?? 'Unknown exercise'}
            </span>
            <Done sets={e.sets} unit={unit} />
            <span className="text-small text-iron-2">Added in this session, not in the plan</span>
          </li>
        ))}
        {day.items.length === 0 && added.length === 0 && (
          <li className="px-4 py-3 text-iron-2">Nothing planned on this day.</li>
        )}
      </ol>
      {/* The athlete's notes close the finished session, under what was done. */}
      {!planOpen && logged?.data.notes && (
        <div className="rounded-lg bg-surface px-4 py-3">
          <p className="font-semibold">Session notes</p>
          <p className="whitespace-pre-line text-iron-2">{logged.data.notes}</p>
        </div>
      )}
      <div className="flex flex-col items-start gap-3" hidden={planOpen}>
        <Link
          to={
            logged
              ? `/log?session=${logged.id}`
              : `/log?date=${date}&block=${refDay.blockId}&week=${String(day.week)}&day=${String(day.day)}`
          }
          className={primaryLink}
        >
          {logged ? 'Edit this session' : 'Start session'}
        </Link>
        <Button
          kind="subtle"
          onClick={() => {
            setPlanOpen(true);
          }}
        >
          Change this day’s plan
        </Button>
        {!logged && <MoveControl refDay={refDay} athleteId={athleteId} onMoved={onMoved} />}
        {/* A logged day can still lose a skip left on it from before. */}
        {(!logged || day.skipped) && <SkipControl refDay={refDay} />}
      </div>
    </section>
  );
}

/**
 * After a swap in Log: change the plan to the exercise that was done, on this day only (the plan
 * was wrong) or on this day number in later weeks too (the swap is for good). The session's swap
 * then follows the plan line, so it counts as done as planned.
 */
function SwapPlanControl({
  refDay,
  session,
  line,
  to,
  toName,
  planName,
  sessions,
}: {
  refDay: PlannedRef;
  session: Rec<Session>;
  line: Prescription;
  to: string;
  toName: string;
  planName: string;
  sessions: readonly Rec<Session>[];
}) {
  const { save } = useData();
  const { blockId, block, day } = refDay;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isLogged = (week: number, dayNumber: number) =>
    sessions.some(
      (s) =>
        s.data.planned?.blockId === blockId &&
        s.data.planned.week === week &&
        s.data.planned.day === dayNumber,
    );
  const targets = (scope: SwapScope) =>
    swapTargets(block, day.week, day.day, line.id, scope, isLogged);
  const laterWeeks = [
    ...new Set(
      targets('later')
        .slice(1)
        .map((t) => t.week),
    ),
  ];

  async function write(scope: SwapScope) {
    setError(null);
    setBusy(true);
    try {
      await save('block', blockId, swapExercise(block, targets(scope), to));
    } catch (e) {
      setError(saveError(e));
      setBusy(false);
      return;
    }
    try {
      // The swap now matches its plan line: link it as done as planned.
      const entries = session.data.entries.map((e) => {
        if (e.replaces !== line.id || e.exerciseId !== to) return e;
        const linked = { ...e, prescriptionId: line.id };
        delete linked.replaces;
        return linked;
      });
      // The server keeps when the session was first saved.
      const next: Partial<Session> = { ...session.data, entries };
      delete next.createdAt;
      await save('session', session.id, next);
    } catch {
      setError(
        'The plan changed, but the session didn’t update. Open it with Edit and save it again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      <p className="text-small text-iron-2">
        {laterWeeks.length > 0
          ? `The plan still says ${planName}. Change it to ${toName} for this day only, or from now on (also day ${String(day.day)} of week${laterWeeks.length === 1 ? '' : 's'} ${laterWeeks.join(', ')}).`
          : `The plan still says ${planName}. Change this day’s plan to ${toName}?`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          kind="quiet"
          className="border border-hairline"
          disabled={busy}
          onClick={() => void write('day')}
        >
          Fix this day’s plan
        </Button>
        {laterWeeks.length > 0 && (
          <Button
            kind="quiet"
            className="border border-hairline"
            disabled={busy}
            onClick={() => void write('later')}
          >
            Use from now on
          </Button>
        )}
      </div>
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
    </div>
  );
}

const REASONS = SKIP_REASONS.map((r) => [r, SKIP_LABEL[r]] as const);

/**
 * Move a planned day to another date: only that day moves, and never onto a date that already has
 * a planned day. A skip comes off (the day is moved to be done then).
 */
function MoveControl({
  refDay,
  athleteId,
  onMoved,
}: {
  refDay: PlannedRef;
  athleteId: string;
  onMoved: (date: string) => void;
}) {
  const { save } = useData();
  const data = useAppData();
  const { blockId, block, day } = refDay;
  const today = todayIn(new Date());
  const from = day.date ?? today;
  const [open, setOpen] = useState(false);
  // A missed day moves to today by default; today's or a later one, to the day after it.
  const [date, setDate] = useState(from < today ? today : addDays(from, 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dateId = useId();

  async function move() {
    setError(null);
    if (!isIsoDate(date)) {
      setError('Pick a date.');
      return;
    }
    if (date === day.date) {
      setError('That’s already this day’s date.');
      return;
    }
    if (date < block.startDate) {
      setError(`${block.name} starts ${formatDay(block.startDate)}. Pick that day or later.`);
      return;
    }
    const taken = plannedOn(data.blocks, athleteId, date, { includeDone: true });
    if (taken) {
      setError(
        `${formatDay(date)} already has ${taken.block.name}, week ${String(taken.day.week)} day ${String(taken.day.day)}. Pick another day, or move that one first.`,
      );
      return;
    }
    setBusy(true);
    try {
      await save('block', blockId, moveDay(block, day.week, day.day, date));
      setOpen(false);
      onMoved(date);
    } catch (e) {
      setError(saveError(e));
    } finally {
      setBusy(false);
    }
  }

  const alert = <div role="alert">{error && <Problem>{error}</Problem>}</div>;
  if (!open) {
    return (
      <Button
        kind="subtle"
        onClick={() => {
          setOpen(true);
        }}
      >
        Move to another day
      </Button>
    );
  }
  return (
    <form
      aria-label="Move this day"
      className="flex w-full flex-col gap-3 rounded-lg bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void move();
      }}
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={dateId} className="font-semibold">
          New date
        </label>
        <input
          id={dateId}
          type="date"
          className="block w-full rounded-md border border-iron-2 bg-surface px-3 py-2 text-body text-iron"
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
          }}
        />
        <p className="text-small text-iron-2">Only this day moves; the days after it stay put.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          Move day
        </Button>
        <Button
          kind="quiet"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Cancel
        </Button>
      </div>
      {alert}
    </form>
  );
}

/** Skip a planned day with a reason (or undo the skip). Saved on the block's planned day. */
function SkipControl({ refDay }: { refDay: PlannedRef }) {
  const { save } = useData();
  const { blockId, block, day } = refDay;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<SkipReason>('schedule');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noteId = useId();

  async function write(skip: Skip | null) {
    setError(null);
    setBusy(true);
    try {
      await save('block', blockId, skipDay(block, day.week, day.day, skip));
      setOpen(false);
      setNote('');
    } catch (e) {
      setError(saveError(e));
    } finally {
      setBusy(false);
    }
  }

  const alert = <div role="alert">{error && <Problem>{error}</Problem>}</div>;
  if (day.skipped) {
    return (
      <>
        <Button kind="subtle" disabled={busy} onClick={() => void write(null)}>
          Undo skip
        </Button>
        {alert}
      </>
    );
  }
  if (!open) {
    return (
      <>
        <Button
          kind="subtle"
          onClick={() => {
            setOpen(true);
          }}
        >
          Skip this day
        </Button>
        {alert}
      </>
    );
  }
  const trimmed = note.trim();
  return (
    <form
      aria-label="Skip this day"
      className="flex w-full flex-col gap-3 rounded-lg bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void write({ reason, ...(trimmed ? { note: trimmed } : {}) });
      }}
    >
      <Segmented
        label="Why are you skipping?"
        hideLabel={false}
        options={REASONS}
        value={reason}
        onChange={setReason}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor={noteId} className="text-small text-iron-2">
          Note (optional)
        </label>
        <textarea
          id={noteId}
          className="block min-h-20 w-full rounded-md border border-iron-2 bg-surface px-3 py-2 text-body text-iron"
          maxLength={300}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
      </div>
      {reason === 'pain' && (
        <p className="text-small text-iron-2">
          If it keeps hurting, it’s worth seeing a physio or doctor.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          Skip day
        </Button>
        <Button
          kind="quiet"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Cancel
        </Button>
      </div>
      {alert}
    </form>
  );
}
