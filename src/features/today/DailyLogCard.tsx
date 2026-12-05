/**
 * The daily log: bodyweight and the optional fields, for today or any earlier day. Each box saves
 * on its own a moment after typing stops, when you leave it, or when the app is hidden (an emptied
 * box clears it), so it can be filled in through the day; the checkbox saves when ticked. Waiting
 * for the box to be left wasn't enough: on an iPhone, tapping the page or closing the app doesn't
 * leave it. A box shows what's saved, including saves from another
 * device, unless it holds an edit not saved yet. Points need entries within 3 days, which the
 * server enforces with its own clock.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { ApiError } from '../../app/api';
import { useAppData, useData, type DayValues } from '../../app/dataContext';
import { Problem } from '../../app/ui';
import { formatDay, todayIn } from '../../lib/dates';
import { weekStart } from '../../lib/days';
import { walkWeek, type WalkWeek } from '../../lib/points';
import type { DayLog } from '../../lib/schemas';

/** A box saves this long after the last keystroke. */
export const SAVE_PAUSE_MS = 1500;

const field =
  'mt-1 block min-h-11 w-full rounded-md border border-iron-2 bg-surface px-3 text-body text-iron tabular';

type NumKey = 'calories' | 'protein' | 'carbs' | 'fat' | 'steps' | 'sleepHours';

const NUMBERS: { key: NumKey; label: string; step: string }[] = [
  { key: 'calories', label: 'Calories', step: '1' },
  { key: 'protein', label: 'Protein (g)', step: '1' },
  { key: 'carbs', label: 'Carbs (g)', step: '1' },
  { key: 'fat', label: 'Fat (g)', step: '1' },
  { key: 'steps', label: 'Steps', step: '1' },
  { key: 'sleepHours', label: 'Sleep (hours)', step: '0.25' },
];

function toText(v: number | undefined): string {
  return v === undefined ? '' : String(v);
}

/** A box's text as a number: null when empty, 'bad' when not a number of 0 or more. */
function parse(s: string): number | null | 'bad' {
  if (s.trim() === '') return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : 'bad';
}

type Save = (values: DayValues) => Promise<void>;

export function DailyLogCard({
  athleteId,
  unit,
  date,
}: {
  athleteId: string;
  unit: 'lb' | 'kg';
  date: string;
}) {
  const data = useAppData();
  const { saveDay } = useData();
  const ids = { heading: useId() };
  const today = todayIn(new Date());
  const day: DayLog | undefined = data.days.find(
    (d) => d.data.athleteId === athleteId && d.data.date === date,
  )?.data;
  const week = walkWeek(
    data.days.filter((d) => d.data.athleteId === athleteId).map((d) => d.data),
    data.targets.filter((t) => t.data.athleteId === athleteId).map((t) => t.data),
    date,
  );
  return (
    <section aria-labelledby={ids.heading} className="flex flex-col gap-3">
      <h2 id={ids.heading} className="text-lead font-semibold">
        Daily log
      </h2>
      {date > today ? (
        <p className="text-iron-2">The daily log for {formatDay(date)} opens on the day.</p>
      ) : (
        date !== today && (
          <p className="text-small text-iron-2">
            Filling in {formatDay(date)}. Entries made more than 3 days after a day don’t earn
            points.
          </p>
        )
      )}
      {/* A new form per athlete and day, so edits never carry over to another day. */}
      {date <= today && (
        <DailyLogForm
          key={`${athleteId}-${date}`}
          unit={unit}
          day={day}
          week={week}
          thisWeek={week.from === weekStart(today)}
          save={(values) => saveDay(athleteId, date, values)}
        />
      )}
    </section>
  );
}

function DailyLogForm({
  unit,
  day,
  week,
  thisWeek,
  save,
}: {
  unit: 'lb' | 'kg';
  day: DayLog | undefined;
  /** Incline walks so far in the shown day's week. */
  week: WalkWeek;
  thisWeek: boolean;
  save: Save;
}) {
  const ids = { walk: useId() };
  const [status, setStatus] = useState<string | null>(null);
  const [walkError, setWalkError] = useState<string | null>(null);
  const saved = (label: string) => {
    setStatus(`${label} saved.`);
  };

  // The checkbox follows what's saved; a tick saves at once, keeping the saved minutes.
  const savedDone = day?.inclineWalk?.done ?? false;
  const [walkDone, setWalkDone] = useState(savedDone);
  const [prevDone, setPrevDone] = useState(savedDone);
  if (savedDone !== prevDone) {
    setPrevDone(savedDone);
    setWalkDone(savedDone);
  }
  const savedMinutes = day?.inclineWalk?.minutes;

  async function tick(done: boolean) {
    setWalkDone(done);
    setWalkError(null);
    try {
      await save({
        inclineWalk: {
          done,
          ...(done && savedMinutes !== undefined ? { minutes: savedMinutes } : {}),
        },
      });
      saved('Incline walk');
    } catch (e) {
      setWalkDone(!done);
      setWalkError(e instanceof ApiError ? e.message : 'Saving failed. Try again.');
    }
  }

  return (
    <form
      className="flex flex-col gap-4 rounded-lg bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
      }}
    >
      <p className="text-small text-iron-2">Each box saves when you stop typing.</p>
      <DayBox
        label={`Bodyweight (${unit})`}
        name="Bodyweight"
        inputMode="decimal"
        saved={toText(day?.bodyweight?.value)}
        onSaved={saved}
        save={(n) => save({ bodyweight: n === null ? null : { value: n, unit } })}
      />
      <div className="grid grid-cols-2 gap-3">
        {NUMBERS.map(({ key, label, step }) => (
          <DayBox
            key={key}
            label={label}
            name={label.replace(/ \(.*\)$/, '')}
            inputMode={step === '1' ? 'numeric' : 'decimal'}
            saved={toText(day?.[key])}
            onSaved={saved}
            save={(n) =>
              save({
                [key]:
                  n === null ? null : key === 'steps' || key === 'calories' ? Math.round(n) : n,
              })
            }
          />
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <label htmlFor={ids.walk} className="flex min-h-11 items-center gap-2 font-semibold">
          <input
            id={ids.walk}
            type="checkbox"
            className="size-5"
            checked={walkDone}
            onChange={(e) => {
              void tick(e.target.checked);
            }}
          />
          Incline walk done
        </label>
        <div className="w-32">
          <DayBox
            label="Minutes"
            name="Walk minutes"
            inputMode="numeric"
            saved={toText(savedMinutes)}
            onSaved={saved}
            save={async (n) => {
              // Minutes mean the walk was done; clearing them keeps the tick as it is.
              await save({
                inclineWalk:
                  n === null ? { done: walkDone } : { done: true, minutes: Math.round(n) },
              });
              if (n !== null) setWalkDone(true);
            }}
          />
        </div>
      </div>
      {walkError && <Problem>{walkError}</Problem>}
      <WalkWeekLine week={week} thisWeek={thisWeek} />
      <div role="status" aria-live="polite" className="empty:sr-only">
        {status && <p className="text-small text-plate-green">{status}</p>}
      </div>
    </form>
  );
}

/**
 * "This week: 95 of 150 min, 3 walks.", with a bar toward the weekly target when there is one.
 * Hidden with no target and no walks that week.
 */
function WalkWeekLine({ week, thisWeek }: { week: WalkWeek; thisWeek: boolean }) {
  const { minutes, walks, withoutMinutes, target } = week;
  const label = thisWeek ? 'This week' : `Week of ${formatDay(week.from)}`;
  const amount =
    target === null ? `${String(minutes)} min` : `${String(minutes)} of ${String(target)} min`;
  const count = walks === 0 ? 'no walks yet' : `${String(walks)} ${walks === 1 ? 'walk' : 'walks'}`;
  const hit = target !== null && minutes >= target;
  // Nothing to track for someone with no weekly target who hasn't walked this week.
  if (target === null && walks === 0) return null;
  return (
    <div className="-mt-2 flex flex-col gap-1.5">
      <p className="text-small text-iron-2">
        <span className="font-semibold text-iron">
          {label}: <span className="tabular-nums">{amount}</span>
        </span>
        , {count}
        {withoutMinutes > 0 && `, ${String(withoutMinutes)} without minutes`}.
        {hit && <span className="font-semibold text-plate-green"> Target hit.</span>}
      </p>
      {target !== null && (
        <span aria-hidden="true" className="block h-1.5 rounded-full bg-hairline">
          <span
            className="block h-1.5 rounded-full bg-plate-green"
            style={{ width: `${String(Math.min(100, (minutes / target) * 100))}%` }}
          />
        </span>
      )}
    </div>
  );
}

/**
 * One number box. It shows the saved value until edited. An edit saves (or names what's wrong
 * with it) a moment after typing stops, when the box is left, or when the app is hidden; saves
 * run one at a time, the latest text last. If it unmounts with an edit not saved, it's saved then.
 */
function DayBox({
  label,
  name,
  inputMode,
  saved,
  save,
  onSaved,
}: {
  label: string;
  /** The field's name in messages, such as "Bodyweight". */
  name: string;
  inputMode: 'numeric' | 'decimal';
  saved: string;
  save: (n: number | null) => Promise<void>;
  onSaved: (name: string) => void;
}) {
  const id = useId();
  const errorId = useId();
  const [text, setText] = useState(saved);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Follow what's saved (a reload, another device) unless an edit is waiting to save.
  const [prevSaved, setPrevSaved] = useState(saved);
  if (saved !== prevSaved) {
    setPrevSaved(saved);
    if (!dirty) setText(saved);
  }

  // The box's text as typed, and the text of a save on its way, read after awaits and on unmount.
  const typed = useRef(text);
  const sending = useRef<string | null>(null);
  // The latest edit, for saving on unmount without re-subscribing on every keystroke.
  const pending = useRef<{ text: string; save: typeof save } | null>(null);
  // The latest commit, for timers and listeners; `again` asks for one more after the running save.
  const latestCommit = useRef<() => Promise<void>>(() => Promise.resolve());
  const again = useRef(false);
  useEffect(() => {
    typed.current = text;
    pending.current = dirty ? { text, save } : null;
    latestCommit.current = commit;
  });
  // Typing stopped: save without waiting for the box to be left.
  useEffect(() => {
    if (!dirty) return;
    const timer = window.setTimeout(() => {
      void latestCommit.current();
    }, SAVE_PAUSE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [text, dirty]);
  // The app is hidden (another app, the phone locked, the app closed): save what's typed now.
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === 'hidden') void latestCommit.current();
    };
    const leaving = () => {
      void latestCommit.current();
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', leaving);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', leaving);
    };
  }, []);
  useEffect(
    () => () => {
      const left = pending.current;
      if (!left || left.text === sending.current) return;
      const n = parse(left.text);
      if (n !== 'bad') void left.save(n).catch(() => undefined);
    },
    [],
  );

  async function commit() {
    if (!dirty) return;
    if (sending.current !== null) {
      again.current = true;
      return;
    }
    const n = parse(text);
    if (n === 'bad') {
      setError(`${name} must be a number.`);
      return;
    }
    const sent = text;
    sending.current = sent;
    setError(null);
    try {
      await save(n);
      // Typed more while it saved: that edit is still waiting.
      if (typed.current === sent) setDirty(false);
      onSaved(name);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Saving failed. Try again.');
    } finally {
      sending.current = null;
      // Asked again while saving: save once more only if the text changed meanwhile.
      if (again.current) {
        again.current = false;
        if (typed.current !== sent) void latestCommit.current();
      }
    }
  }

  return (
    <div>
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <input
        id={id}
        className={field}
        inputMode={inputMode}
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => {
          setText(e.target.value);
          setDirty(true);
        }}
        onKeyDown={(e) => {
          // Enter leaves the box, which saves it.
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onBlur={() => {
          void commit();
        }}
      />
      {error && (
        <div id={errorId} className="mt-1 text-small">
          <Problem>{error}</Problem>
        </div>
      )}
    </div>
  );
}
