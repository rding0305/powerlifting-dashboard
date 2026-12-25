/**
 * The form for one planned exercise: sets, reps (number, range, AMRAP or per set), load (weight,
 * % of e1RM, work up, per set, % of the day's single, or for a machine steps from last time), RPE,
 * kind and note. Used by the week list and the week grid.
 */
import { useId, useState } from 'react';
import type { Rec } from '../../app/dataContext';
import { NumberInput } from '../../app/NumberInput';
import { Button, Problem } from '../../app/ui';
import { SET_TAGS, type Exercise, type Prescription } from '../../lib/schemas';
import { Segmented } from '../../app/Segmented';
import { STEP_CHOICES, stepText } from '../../lib/stepLoad';
import { field, newId } from './shared';

const TAG_LABEL: Record<Prescription['tag'], string> = {
  'warm-up': 'Warm-up',
  'last-warm-up': 'Last warm-up',
  working: 'Working',
  top: 'Top set',
  overwarm: 'Overwarm single',
  'back-off': 'Back-off',
  attempt: 'Attempt',
};

/** The last logged sets, shown while planning so the next week can be set from them. */
export function LastLogged({ text }: { text: string | null }) {
  return text ? <p className="text-small text-iron-2 tabular">{text}</p> : null;
}

/** What back-offs off the single round to, in the unit the single is lifted in. */
export function RoundTo({
  unit,
  value,
  onChange,
}: {
  unit: 'lb' | 'kg';
  value: 2.5 | 5;
  onChange: (value: 2.5 | 5) => void;
}) {
  return (
    <Segmented
      label="Round to the nearest"
      hideLabel={false}
      options={[
        ['2.5', `2.5 ${unit}`],
        ['5', `5 ${unit}`],
      ]}
      value={value === 5 ? '5' : '2.5'}
      onChange={(v) => {
        onChange(v === '5' ? 5 : 2.5);
      }}
    />
  );
}

export function PrescriptionForm({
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
    steps: useId(),
    stepsHelp: useId(),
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
      : initial?.load.kind === 'percent' || initial?.load.kind === 'ofSingle'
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
  // Back-offs at a share of the day's single: what they round to.
  const [roundTo, setRoundTo] = useState<2.5 | 5>(
    initial?.load.kind === 'ofSingle' ? initial.load.roundTo : unit === 'kg' ? 2.5 : 5,
  );
  // Steps from last time: for a machine, whose stack the coach may not know.
  const [steps, setSteps] = useState(initial?.load.kind === 'step' ? initial.load.steps : 1);
  const machine = exercises.find((e) => e.id === exerciseId)?.data.loadType === 'machine';
  const stepChoices = [...new Set([...STEP_CHOICES, steps])].sort((a, b) => a - b);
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
    if (loadKind === 'step' && !machine) {
      setError('“Steps from last time” is for machines. Choose another load.');
      return;
    }
    if (loadKind === 'ofSingle' && !(load !== null && load >= 40 && load <= 100)) {
      setError('The share of the single must be 40–100%.');
      return;
    }
    const loadValue: Prescription['load'] =
      loadKind === 'open'
        ? { kind: 'open' }
        : loadKind === 'step'
          ? { kind: 'step', steps }
          : loadKind === 'ofSingle'
            ? { kind: 'ofSingle', percent: load ?? 0, roundTo }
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
              const k = (['weight', 'percent', 'ofSingle', 'open', 'perSet', 'step'] as const).find(
                (x) => x === e.target.value,
              );
              if (k) setLoadKind(k);
            }}
          >
            <option value="weight">Weight</option>
            <option value="percent">% of e1RM</option>
            <option value="ofSingle">% of the single</option>
            <option value="open">Work up</option>
            <option value="perSet">Per set</option>
            {(machine || loadKind === 'step') && <option value="step">Steps from last time</option>}
          </select>
        </div>
        {loadKind === 'step' && (
          <div className="col-span-2">
            <label htmlFor={ids.steps} className="font-semibold">
              Steps
            </label>
            <select
              id={ids.steps}
              className={field}
              aria-describedby={ids.stepsHelp}
              value={steps}
              onChange={(e) => {
                setSteps(Number(e.target.value));
              }}
            >
              {stepChoices.map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'Same weight' : stepText(n)}
                </option>
              ))}
            </select>
          </div>
        )}
        {(loadKind === 'weight' || loadKind === 'percent' || loadKind === 'ofSingle') && (
          <div>
            <label htmlFor={ids.load} className="font-semibold">
              {loadKind === 'weight' ? 'Load' : 'Percent'}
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
      {loadKind === 'ofSingle' && (
        <>
          <RoundTo unit={unit} value={roundTo} onChange={setRoundTo} />
          <p className="text-small text-iron-2">
            Counts from the single of this exercise made earlier that day. On a day planned without
            one, it counts from the last single in the 7 days before. Log fills the weight in.
          </p>
        </>
      )}
      {loadKind === 'step' && (
        <p id={ids.stepsHelp} className="text-small text-iron-2">
          Counts from the heaviest working set of their last session on this exercise. They move the
          pin and type the weight the stack shows.
        </p>
      )}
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
