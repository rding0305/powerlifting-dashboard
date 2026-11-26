/**
 * The daily log: bodyweight and the optional fields, for today or any earlier day. Each field
 * saves on its own (an empty box clears it). Points need entries within 3 days, which the
 * server enforces with its own clock.
 */
import { useId, useState } from 'react';
import { ApiError } from '../../app/api';
import { useAppData, useData, type DayValues } from '../../app/dataContext';
import { Button, Problem } from '../../app/ui';
import { addDays } from '../../lib/days';
import { formatDay, todayIn } from '../../lib/dates';
import type { DayLog } from '../../lib/schemas';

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

export function DailyLogCard({ athleteId, unit }: { athleteId: string; unit: 'lb' | 'kg' }) {
  const data = useAppData();
  const { saveDay } = useData();
  const ids = { heading: useId(), date: useId(), bw: useId(), walk: useId(), minutes: useId() };
  const today = todayIn(new Date());
  const [date, setDate] = useState(today);
  const day: DayLog | undefined = data.days.find(
    (d) => d.data.athleteId === athleteId && d.data.date === date,
  )?.data;
  return (
    <section aria-labelledby={ids.heading} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id={ids.heading} className="text-lead font-semibold">
          Daily log
        </h2>
        <div>
          <label htmlFor={ids.date} className="sr-only">
            Day
          </label>
          <input
            id={ids.date}
            type="date"
            className={`${field} mt-0 w-auto`}
            value={date}
            max={today}
            min={addDays(today, -365)}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
        </div>
      </div>
      {date !== today && (
        <p className="text-small text-iron-2">
          Filling in {formatDay(date)}. Entries made more than 3 days after a day don’t earn points.
        </p>
      )}
      {/* Remount the form per athlete and day so it always starts from what's saved. */}
      <DailyLogForm
        key={`${athleteId}-${date}`}
        athleteId={athleteId}
        date={date}
        unit={unit}
        day={day}
        saveDay={saveDay}
        ids={ids}
      />
    </section>
  );
}

function DailyLogForm({
  athleteId,
  date,
  unit,
  day,
  saveDay,
  ids,
}: {
  athleteId: string;
  date: string;
  unit: 'lb' | 'kg';
  day: DayLog | undefined;
  saveDay: (athleteId: string, date: string, values: DayValues) => Promise<void>;
  ids: { bw: string; walk: string; minutes: string };
}) {
  const numberIds = useId();
  const [bw, setBw] = useState(toText(day?.bodyweight?.value));
  const [nums, setNums] = useState<Record<NumKey, string>>(
    () =>
      Object.fromEntries(NUMBERS.map(({ key }) => [key, toText(day?.[key])])) as Record<
        NumKey,
        string
      >,
  );
  const [walkDone, setWalkDone] = useState(day?.inclineWalk?.done ?? false);
  const [walkMinutes, setWalkMinutes] = useState(toText(day?.inclineWalk?.minutes));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const num = (s: string): number | null | 'bad' => {
    if (s.trim() === '') return null;
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : 'bad';
  };

  async function submit() {
    setError(null);
    setSaved(false);
    const values: DayValues = {};
    const weight = num(bw);
    if (weight === 'bad') {
      setError('Bodyweight must be a number.');
      return;
    }
    if (weight !== null || day?.bodyweight)
      values.bodyweight = weight === null ? null : { value: weight, unit };
    for (const { key, label } of NUMBERS) {
      const v = num(nums[key]);
      if (v === 'bad') {
        setError(`${label} must be a number.`);
        return;
      }
      if (v !== null || day?.[key] !== undefined) {
        values[key] = v === null ? null : key === 'steps' || key === 'calories' ? Math.round(v) : v;
      }
    }
    const minutes = num(walkMinutes);
    if (minutes === 'bad') {
      setError('Walk minutes must be a number.');
      return;
    }
    if (walkDone || minutes !== null || day?.inclineWalk) {
      values.inclineWalk =
        !walkDone && minutes === null
          ? { done: false }
          : { done: walkDone, ...(minutes === null ? {} : { minutes: Math.round(minutes) }) };
    }
    setBusy(true);
    try {
      await saveDay(athleteId, date, values);
      setSaved(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Saving failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4 rounded-lg bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div>
        <label htmlFor={ids.bw} className="font-semibold">
          Bodyweight ({unit})
        </label>
        <input
          id={ids.bw}
          className={field}
          inputMode="decimal"
          value={bw}
          onChange={(e) => {
            setBw(e.target.value);
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {NUMBERS.map(({ key, label, step }) => (
          <div key={key}>
            <label htmlFor={`${numberIds}-${key}`} className="font-semibold">
              {label}
            </label>
            <input
              id={`${numberIds}-${key}`}
              className={field}
              inputMode={step === '1' ? 'numeric' : 'decimal'}
              value={nums[key]}
              onChange={(e) => {
                setNums((n) => ({ ...n, [key]: e.target.value }));
              }}
            />
          </div>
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
              setWalkDone(e.target.checked);
            }}
          />
          Incline walk done
        </label>
        <div className="w-32">
          <label htmlFor={ids.minutes} className="font-semibold">
            Minutes
          </label>
          <input
            id={ids.minutes}
            className={field}
            inputMode="numeric"
            value={walkMinutes}
            onChange={(e) => {
              setWalkMinutes(e.target.value);
            }}
          />
        </div>
      </div>
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
      <div role="status" aria-live="polite" className="empty:sr-only">
        {saved && <p className="text-plate-green">Saved.</p>}
      </div>
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save daily log'}
        </Button>
      </div>
    </form>
  );
}
