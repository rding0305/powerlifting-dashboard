/**
 * Exercises: the shared library every plan and log picks from. Add, rename, give aliases (the
 * names the import and typing match), and say which lift a variation counts toward and which
 * muscles it trains. Exercises are never deleted on their own: logged sets point at them. One
 * logged under two names is merged into the other instead, sets and plan lines included.
 */
import { useId, useState } from 'react';
import { ApiError } from '../../app/api';
import { useAppData, useData, type Rec } from '../../app/dataContext';
import { Button, Problem } from '../../app/ui';
import { nameKey } from '../../lib/exerciseNames';
import {
  exerciseSchema,
  LIFTS,
  LOAD_TYPES,
  MUSCLES,
  type Exercise,
  type Lift,
  type Muscle,
} from '../../lib/schemas';
import { field } from '../plan/shared';

const ROLE_LABEL: Record<Exercise['role'], string> = {
  competition: 'Competition lift',
  variation: 'Variation',
  accessory: 'Accessory',
};
const LIFT_LABEL: Record<Lift, string> = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' };
const LOAD_LABEL: Record<(typeof LOAD_TYPES)[number], string> = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell (per hand)',
  machine: 'Machine or cable',
  bodyweight: 'Bodyweight (+ added load)',
};
const muscleLabel = (m: Muscle) => m.replace('-', ' ').replace(/^./, (c) => c.toUpperCase());

/** Names (and aliases) already used by other exercises, by match key. */
function takenNames(exercises: Rec<Exercise>[], exceptId: string | undefined): Map<string, string> {
  const taken = new Map<string, string>();
  for (const e of exercises) {
    if (e.id === exceptId) continue;
    for (const n of [e.data.name, ...e.data.aliases]) taken.set(nameKey(n), e.data.name);
  }
  return taken;
}

function MuscleChecks({
  legend,
  value,
  onChange,
}: {
  legend: string;
  value: Muscle[];
  onChange: (next: Muscle[]) => void;
}) {
  return (
    <fieldset>
      <legend className="font-semibold">{legend}</legend>
      <div className="mt-1 flex flex-wrap gap-1">
        {MUSCLES.map((m) => {
          const on = value.includes(m);
          return (
            <label
              key={m}
              className={`flex min-h-11 items-center gap-2 rounded-md border px-3 ${
                on ? 'border-iron bg-iron text-on-iron' : 'border-hairline'
              }`}
            >
              <input
                type="checkbox"
                className="size-4"
                checked={on}
                onChange={(e) => {
                  onChange(e.target.checked ? [...value, m] : value.filter((x) => x !== m));
                }}
              />
              {muscleLabel(m)}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Merge an exercise into another: its sets and plan lines move there, its names become aliases. */
function MergeControl({ from, onMerged }: { from: Rec<Exercise>; onMerged: () => void }) {
  const { exercises } = useAppData();
  const { mergeExercise } = useData();
  const selectId = useId();
  const others = exercises
    .filter((e) => e.id !== from.id)
    .sort((a, b) => a.data.name.localeCompare(b.data.name));
  const [into, setInto] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const target = others.find((e) => e.id === into);

  async function merge() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await mergeExercise(from.id, target.id);
      onMerged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Merging failed. Try again.');
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 border-t border-hairline pt-4">
      <label htmlFor={selectId} className="font-semibold">
        Merge into another exercise
      </label>
      <p id={`${selectId}-hint`} className="text-small text-iron-2">
        For the same exercise logged under two names.
      </p>
      <div className="flex gap-2">
        <select
          id={selectId}
          aria-describedby={`${selectId}-hint`}
          className={field}
          value={into}
          disabled={confirm}
          onChange={(e) => {
            setInto(e.target.value);
          }}
        >
          <option value="">Choose…</option>
          {others.map((e) => (
            <option key={e.id} value={e.id}>
              {e.data.name}
            </option>
          ))}
        </select>
        {!confirm && (
          <Button
            kind="quiet"
            disabled={!target}
            onClick={() => {
              setConfirm(true);
            }}
          >
            Merge
          </Button>
        )}
      </div>
      {confirm && target && (
        <div className="flex flex-col gap-2 rounded-lg border border-plate-red p-4">
          <p>
            Move every logged set and plan line of {from.data.name} to {target.data.name}, keep “
            {from.data.name}” as another name for it, and remove {from.data.name}? This can’t be
            undone.
          </p>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={() => void merge()}>
              {busy ? 'Merging…' : 'Merge'}
            </Button>
            <Button
              kind="quiet"
              onClick={() => {
                setConfirm(false);
              }}
            >
              Keep both
            </Button>
          </div>
        </div>
      )}
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
    </div>
  );
}

function ExerciseForm({ initial, onDone }: { initial: Rec<Exercise> | null; onDone: () => void }) {
  const { exercises } = useAppData();
  const { save } = useData();
  const ids = {
    name: useId(),
    aliases: useId(),
    role: useId(),
    lift: useId(),
    load: useId(),
    unit: useId(),
  };
  const start = initial?.data;
  const [name, setName] = useState(start?.name ?? '');
  const [aliases, setAliases] = useState(start?.aliases.join(', ') ?? '');
  const [role, setRole] = useState<Exercise['role']>(start?.role ?? 'accessory');
  const [lift, setLift] = useState<Lift>(start?.lift ?? 'squat');
  const [loadType, setLoadType] = useState<Exercise['loadType']>(start?.loadType ?? 'barbell');
  const [unit, setUnit] = useState<Exercise['defaultUnit']>(start?.defaultUnit ?? 'lb');
  const [primary, setPrimary] = useState<Muscle[]>(start?.primary ?? []);
  const [secondary, setSecondary] = useState<Muscle[]>(start?.secondary ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    const aliasList = [
      ...new Set(
        aliases
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean),
      ),
    ];
    const taken = takenNames(exercises, initial?.id);
    const clash = [name, ...aliasList].find((n) => taken.has(nameKey(n)));
    if (clash) {
      setError(`“${clash}” already means ${taken.get(nameKey(clash)) ?? 'another exercise'}.`);
      return;
    }
    const parsed = exerciseSchema.safeParse({
      name: name.trim(),
      aliases: aliasList,
      role,
      ...(role === 'accessory' ? {} : { lift }),
      primary,
      secondary: secondary.filter((m) => !primary.includes(m)),
      loadType,
      defaultUnit: unit,
    });
    if (!parsed.success) {
      setError('Check the name (1–60 characters), up to 6 main and 8 helper muscles.');
      return;
    }
    setBusy(true);
    try {
      await save('exercise', initial?.id, parsed.data);
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Saving failed. Try again.');
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4 rounded-lg border border-iron p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div>
        <label htmlFor={ids.name} className="font-semibold">
          Name
        </label>
        <input
          id={ids.name}
          className={field}
          maxLength={60}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </div>
      <div>
        <label htmlFor={ids.aliases} className="font-semibold">
          Other names
        </label>
        <input
          id={ids.aliases}
          className={field}
          aria-describedby={`${ids.aliases}-hint`}
          value={aliases}
          onChange={(e) => {
            setAliases(e.target.value);
          }}
        />
        <p id={`${ids.aliases}-hint`} className="mt-1 text-small text-iron-2">
          Separate with commas, e.g. LB Squat, Low bar.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={ids.role} className="font-semibold">
            Kind
          </label>
          <select
            id={ids.role}
            className={field}
            value={role}
            onChange={(e) => {
              const r = (['competition', 'variation', 'accessory'] as const).find(
                (x) => x === e.target.value,
              );
              if (r) setRole(r);
            }}
          >
            {(['competition', 'variation', 'accessory'] as const).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </div>
        {role !== 'accessory' && (
          <div>
            <label htmlFor={ids.lift} className="font-semibold">
              Counts toward
            </label>
            <select
              id={ids.lift}
              className={field}
              value={lift}
              onChange={(e) => {
                const l = LIFTS.find((x) => x === e.target.value);
                if (l) setLift(l);
              }}
            >
              {LIFTS.map((l) => (
                <option key={l} value={l}>
                  {LIFT_LABEL[l]}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={ids.load} className="font-semibold">
            Loaded with
          </label>
          <select
            id={ids.load}
            className={field}
            value={loadType}
            onChange={(e) => {
              const l = LOAD_TYPES.find((x) => x === e.target.value);
              if (l) setLoadType(l);
            }}
          >
            {LOAD_TYPES.map((l) => (
              <option key={l} value={l}>
                {LOAD_LABEL[l]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={ids.unit} className="font-semibold">
            Usual unit
          </label>
          <select
            id={ids.unit}
            className={field}
            value={unit}
            onChange={(e) => {
              setUnit(e.target.value === 'kg' ? 'kg' : 'lb');
            }}
          >
            <option value="lb">lb</option>
            <option value="kg">kg</option>
          </select>
        </div>
      </div>
      <MuscleChecks
        legend="Main muscles (count as a full set)"
        value={primary}
        onChange={setPrimary}
      />
      <MuscleChecks
        legend="Helper muscles (count as half a set)"
        value={secondary.filter((m) => !primary.includes(m))}
        onChange={setSecondary}
      />
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : initial ? 'Save exercise' : 'Add exercise'}
        </Button>
        <Button kind="quiet" onClick={onDone}>
          Cancel
        </Button>
      </div>
      {initial && <MergeControl from={initial} onMerged={onDone} />}
    </form>
  );
}

export function ExercisesSection() {
  const heading = useId();
  const searchId = useId();
  const { exercises } = useAppData();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const key = nameKey(query);
  const shown = [...exercises]
    .sort((a, b) => a.data.name.localeCompare(b.data.name))
    .filter((e) => !key || [e.data.name, ...e.data.aliases].some((n) => nameKey(n).includes(key)));

  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-2">
        <h2 id={heading} className="text-lead font-semibold">
          Exercises
        </h2>
        {editing === null && (
          <Button
            kind="quiet"
            onClick={() => {
              setEditing('new');
            }}
          >
            Add exercise
          </Button>
        )}
      </div>
      {editing === 'new' && (
        <ExerciseForm
          initial={null}
          onDone={() => {
            setEditing(null);
          }}
        />
      )}
      <div>
        <label htmlFor={searchId} className="sr-only">
          Find an exercise
        </label>
        <input
          id={searchId}
          type="search"
          className={field}
          placeholder={`Find among ${String(exercises.length)}`}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
        />
      </div>
      <ul className="max-h-120 divide-y divide-hairline overflow-y-auto rounded-lg bg-surface">
        {shown.map((e) => (
          <li key={e.id} className="px-4 py-2">
            {editing === e.id ? (
              <ExerciseForm
                initial={e}
                onDone={() => {
                  setEditing(null);
                }}
              />
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span>
                  <span className="block font-semibold">{e.data.name}</span>
                  <span className="text-small text-iron-2">
                    {ROLE_LABEL[e.data.role]}
                    {e.data.lift ? ` (${LIFT_LABEL[e.data.lift]})` : ''}
                  </span>
                </span>
                <Button
                  kind="quiet"
                  aria-label={`Edit ${e.data.name}`}
                  disabled={editing !== null}
                  onClick={() => {
                    setEditing(e.id);
                  }}
                >
                  Edit
                </Button>
              </div>
            )}
          </li>
        ))}
        {shown.length === 0 && <li className="px-4 py-3 text-iron-2">No exercise by that name.</li>}
      </ul>
    </section>
  );
}
