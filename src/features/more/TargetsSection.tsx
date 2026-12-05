/**
 * Targets for the selected athlete. A change applies from today: today's record is updated or a
 * new one starts today, so past days keep the targets they were scored against.
 */
import { useId, useState } from 'react';
import { ApiError } from '../../app/api';
import { useAthlete } from '../../app/athleteContext';
import { useAppData, useData } from '../../app/dataContext';
import { NumberInput } from '../../app/NumberInput';
import { Button, Problem } from '../../app/ui';
import { formatDay, todayIn } from '../../lib/dates';
import { targetOn } from '../../lib/points';
import { targetSchema, type Target } from '../../lib/schemas';
import { field } from '../plan/shared';

type RangeKey = 'calories' | 'protein' | 'carbs' | 'fat' | 'sleepHours';
const RANGES: [RangeKey, string][] = [
  ['calories', 'Calories'],
  ['protein', 'Protein (g)'],
  ['carbs', 'Carbs (g)'],
  ['fat', 'Fat (g)'],
  ['sleepHours', 'Sleep (hours)'],
];
interface Pair {
  min: number | null;
  max: number | null;
}

function RangeRow({
  label,
  value,
  onChange,
  integer,
}: {
  label: string;
  value: Pair;
  onChange: (next: Pair) => void;
  integer: boolean;
}) {
  const minId = useId();
  const maxId = useId();
  return (
    <fieldset className="grid grid-cols-[1fr_6rem_6rem] items-end gap-2">
      <legend className="sr-only">{label}</legend>
      <span aria-hidden="true" className="pb-3 font-semibold">
        {label}
      </span>
      <div>
        <label htmlFor={minId} className="text-small text-iron-2">
          From
        </label>
        <NumberInput
          id={minId}
          integer={integer}
          className={field}
          value={value.min}
          onValue={(min) => {
            onChange({ ...value, min });
          }}
        />
      </div>
      <div>
        <label htmlFor={maxId} className="text-small text-iron-2">
          To
        </label>
        <NumberInput
          id={maxId}
          integer={integer}
          className={field}
          value={value.max}
          onValue={(max) => {
            onChange({ ...value, max });
          }}
        />
      </div>
    </fieldset>
  );
}

const summary = (t: Target) => {
  const parts = RANGES.flatMap(([k, label]) => {
    const r = t[k];
    return r ? [`${label.replace(/ \(.*\)/, '')} ${String(r.min)}–${String(r.max)}`] : [];
  });
  if (t.steps) parts.push(`${t.steps.min.toLocaleString()}+ steps`);
  if (t.inclineWalk) parts.push('incline walk');
  if (t.inclineWalkWeekMinutes)
    parts.push(`${String(t.inclineWalkWeekMinutes)} min incline walk a week`);
  return parts.join(', ');
};

export function TargetsSection() {
  const heading = useId();
  const { selected } = useAthlete();
  const { targets } = useAppData();
  const [editing, setEditing] = useState(false);
  if (!selected) return null;
  const mine = targets.filter((t) => t.data.athleteId === selected.id);
  const today = todayIn(new Date());
  const current = targetOn(
    mine.map((t) => t.data),
    today,
  );
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-2">
        <h2 id={heading} className="text-lead font-semibold">
          {selected.data.name}’s targets
        </h2>
        {!editing && (
          <Button
            kind="quiet"
            onClick={() => {
              setEditing(true);
            }}
          >
            {current ? 'Change targets' : 'Set targets'}
          </Button>
        )}
      </div>
      {current ? (
        <p>
          {summary(current) || 'No targets.'}{' '}
          <span className="text-iron-2">Since {formatDay(current.effectiveFrom)}.</span>
        </p>
      ) : (
        <p className="text-iron-2">No targets yet, so healthy-habit points can’t score.</p>
      )}
      {editing && (
        <TargetForm
          key={selected.id}
          athleteId={selected.id}
          today={today}
          current={current}
          todayRecordId={mine.find((t) => t.data.effectiveFrom === today)?.id}
          onDone={() => {
            setEditing(false);
          }}
        />
      )}
    </section>
  );
}

function TargetForm({
  athleteId,
  today,
  current,
  todayRecordId,
  onDone,
}: {
  athleteId: string;
  today: string;
  current: Target | null;
  todayRecordId: string | undefined;
  onDone: () => void;
}) {
  const { save } = useData();
  const stepsId = useId();
  const walkId = useId();
  const walkWeekId = useId();
  const [ranges, setRanges] = useState<Record<RangeKey, Pair>>(() => {
    const out = {} as Record<RangeKey, Pair>;
    for (const [k] of RANGES)
      out[k] = { min: current?.[k]?.min ?? null, max: current?.[k]?.max ?? null };
    return out;
  });
  const [steps, setSteps] = useState<number | null>(current?.steps?.min ?? null);
  const [walk, setWalk] = useState(current?.inclineWalk ?? false);
  const [walkWeek, setWalkWeek] = useState<number | null>(current?.inclineWalkWeekMinutes ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    const target: Record<string, unknown> = { athleteId, effectiveFrom: today };
    for (const [k, label] of RANGES) {
      const { min, max } = ranges[k];
      if (min === null && max === null) continue;
      if (min === null || max === null || min > max) {
        setError(`${label}: fill in both ends, the first no higher than the second.`);
        return;
      }
      target[k] = { min, max };
    }
    if (steps !== null) target['steps'] = { min: steps };
    if (walk) target['inclineWalk'] = true;
    if (walkWeek !== null) target['inclineWalkWeekMinutes'] = walkWeek;
    const parsed = targetSchema.safeParse(target);
    if (!parsed.success) {
      setError('A number is out of range. Check the values.');
      return;
    }
    setBusy(true);
    try {
      await save('target', todayRecordId, parsed.data);
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Saving failed. Try again.');
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-lg bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p className="text-small text-iron-2">
        Applies from today. Past days keep the targets they had. Leave a row empty for no target.
      </p>
      {RANGES.map(([k, label]) => (
        <RangeRow
          key={k}
          label={label}
          integer={k !== 'sleepHours'}
          value={ranges[k]}
          onChange={(next) => {
            setRanges({ ...ranges, [k]: next });
          }}
        />
      ))}
      <div className="grid grid-cols-[1fr_12.5rem] items-end gap-2">
        <label htmlFor={stepsId} className="pb-3 font-semibold">
          Steps, at least
        </label>
        <NumberInput id={stepsId} integer className={field} value={steps} onValue={setSteps} />
      </div>
      <label htmlFor={walkId} className="flex min-h-11 items-center gap-2 font-semibold">
        <input
          id={walkId}
          type="checkbox"
          className="size-5"
          checked={walk}
          onChange={(e) => {
            setWalk(e.target.checked);
          }}
        />
        Incline walk each day
      </label>
      <div className="grid grid-cols-[1fr_12.5rem] items-end gap-2">
        <label htmlFor={walkWeekId} className="pb-3 font-semibold">
          Incline walk, minutes a week
        </label>
        <NumberInput
          id={walkWeekId}
          integer
          className={field}
          value={walkWeek}
          onValue={setWalkWeek}
        />
      </div>
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save targets'}
        </Button>
        <Button kind="quiet" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
