/**
 * Adding to a planned day: one exercise, or a last warm-up, single and back-offs at a share of
 * the single in one go (coach, 2026-12-24). The three become ordinary lines, each edited like any
 * other. Used by the week list, the week grid and Today's "Change this day's plan".
 */
import { useId, useState, type ComponentProps } from 'react';
import { NumberInput } from '../../app/NumberInput';
import { Segmented } from '../../app/Segmented';
import { Button, Problem } from '../../app/ui';
import type { Prescription } from '../../lib/schemas';
import { backOffWeight, usualShare } from '../../lib/singleLoad';
import { LastLogged, PrescriptionForm, RoundTo } from './PrescriptionForm';
import { field, newId } from './shared';

type FormProps = Pick<ComponentProps<typeof PrescriptionForm>, 'unit' | 'exercises' | 'lastFor'> & {
  /** The lines to add in order, or null when cancelled. */
  onDone: (lines: Prescription[] | null) => void;
};

const WHAT = [
  ['one', 'One exercise'],
  ['single', 'Single + back-offs'],
] as const;
const SINGLE_RPES = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5];

export function NewExercise({ onDone, ...form }: FormProps) {
  const [what, setWhat] = useState<'one' | 'single'>('one');
  return (
    <div className="flex flex-col gap-3">
      <Segmented label="What to add" options={WHAT} value={what} onChange={setWhat} />
      {what === 'one' ? (
        <PrescriptionForm
          {...form}
          initial={null}
          onDone={(line) => {
            onDone(line && [line]);
          }}
        />
      ) : (
        <SingleForm {...form} onDone={onDone} />
      )}
    </div>
  );
}

function SingleForm({ unit, exercises, lastFor, onDone }: FormProps) {
  const ids = {
    ex: useId(),
    warmUp: useId(),
    warmUpLoad: useId(),
    rpe: useId(),
    sets: useId(),
    reps: useId(),
    percent: useId(),
  };
  const [exerciseId, setExerciseId] = useState('');
  const [withWarmUp, setWithWarmUp] = useState(true);
  const [warmUpLoad, setWarmUpLoad] = useState<number | null>(null);
  const [rpe, setRpe] = useState(8);
  const [sets, setSets] = useState<number | null>(3);
  const [reps, setReps] = useState<number | null>(4);
  // The coach's usual share for these reps and RPE until another is typed.
  const [typed, setTyped] = useState<{ percent: number | null } | null>(null);
  const percent = typed ? typed.percent : usualShare(rpe, reps ?? 0);
  const [roundTo, setRoundTo] = useState<2.5 | 5>(unit === 'kg' ? 2.5 : 5);
  const [error, setError] = useState<string | null>(null);

  const load =
    percent !== null && percent >= 40 && percent <= 100
      ? ({ kind: 'ofSingle', percent, roundTo } as const)
      : null;
  const example = { value: unit === 'kg' ? 100 : 225, unit };

  function add() {
    if (!exerciseId) {
      setError('Choose an exercise.');
      return;
    }
    if (!sets || sets > 30 || !reps || reps > 100) {
      setError('Back-offs need 1–30 sets of 1–100 reps.');
      return;
    }
    if (!load) {
      setError('The share of the single must be 40–100%.');
      return;
    }
    const single = { exerciseId, sets: 1, reps: { kind: 'fixed' as const, n: 1 } };
    onDone([
      ...(withWarmUp
        ? [
            {
              ...single,
              id: newId(),
              load:
                warmUpLoad === null
                  ? { kind: 'open' as const }
                  : { kind: 'weight' as const, weight: { value: warmUpLoad, unit } },
              tag: 'last-warm-up' as const,
            },
          ]
        : []),
      { ...single, id: newId(), load: { kind: 'open' }, rpe: { min: rpe, max: rpe }, tag: 'top' },
      {
        id: newId(),
        exerciseId,
        sets,
        reps: { kind: 'fixed', n: reps },
        load,
        tag: 'back-off',
      },
    ]);
  }

  return (
    <div className="flex flex-col gap-4 rounded-md border border-iron p-3">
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
      <div className="flex flex-col gap-2">
        <label htmlFor={ids.warmUp} className="flex min-h-11 items-center gap-2 font-semibold">
          <input
            id={ids.warmUp}
            type="checkbox"
            className="size-5"
            checked={withWarmUp}
            onChange={(e) => {
              setWithWarmUp(e.target.checked);
            }}
          />
          Last warm-up
        </label>
        {withWarmUp && (
          <div>
            <label htmlFor={ids.warmUpLoad} className="text-small">
              Weight ({unit}), or blank to choose that day
            </label>
            <NumberInput
              id={ids.warmUpLoad}
              className={field}
              value={warmUpLoad}
              onValue={setWarmUpLoad}
            />
          </div>
        )}
      </div>
      <div>
        <label htmlFor={ids.rpe} className="font-semibold">
          Single at RPE
        </label>
        <select
          id={ids.rpe}
          className={field}
          value={rpe}
          onChange={(e) => {
            setRpe(Number(e.target.value));
          }}
        >
          {SINGLE_RPES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="font-semibold">Back-offs</legend>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label htmlFor={ids.sets} className="text-small">
              Sets
            </label>
            <NumberInput id={ids.sets} integer className={field} value={sets} onValue={setSets} />
          </div>
          <div>
            <label htmlFor={ids.reps} className="text-small">
              Reps
            </label>
            <NumberInput id={ids.reps} integer className={field} value={reps} onValue={setReps} />
          </div>
          <div>
            <label htmlFor={ids.percent} className="text-small">
              % of the single
            </label>
            <NumberInput
              id={ids.percent}
              className={field}
              value={percent}
              onValue={(v) => {
                setTyped({ percent: v });
              }}
            />
          </div>
        </div>
        <RoundTo unit={unit} value={roundTo} onChange={setRoundTo} />
        {load && (
          <p className="text-small text-iron-2">
            For example, a {example.value} {unit} single gives back-offs at{' '}
            {backOffWeight(example, load).value} {unit}.
          </p>
        )}
      </fieldset>
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
      <div className="flex gap-2">
        <Button onClick={add}>Add</Button>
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
