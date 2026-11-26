/**
 * Athletes: add, rename, choose units and which rep is timed, reorder the name tabs, archive.
 * Nobody is ever deleted (sessions point at them); archiving hides them from the tabs.
 */
import { useId, useState } from 'react';
import { ApiError } from '../../app/api';
import { useAppData, useData, type Rec } from '../../app/dataContext';
import { Button, Problem } from '../../app/ui';
import { sortAthletes, TIMED_REPS, type Athlete } from '../../lib/schemas';

const field =
  'mt-1 block min-h-11 w-full rounded-md border border-iron-2 bg-surface px-3 text-body text-iron';

const TIMED_LABEL: Record<(typeof TIMED_REPS)[number], string> = {
  last: 'Last rep',
  first: 'First rep',
  slowest: 'Slowest rep',
};

function AthleteForm({
  initial,
  onDone,
  submitLabel,
}: {
  initial: Rec<Athlete> | null;
  onDone: () => void;
  submitLabel: string;
}) {
  const { save } = useData();
  const ids = { name: useId(), unit: useId(), timed: useId() };
  const [name, setName] = useState(initial?.data.name ?? '');
  const [unit, setUnit] = useState<Athlete['unit']>(initial?.data.unit ?? 'lb');
  const [timedRep, setTimedRep] = useState<Athlete['timedRep']>(initial?.data.timedRep ?? 'last');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await save('athlete', initial?.id, {
        ...(initial?.data ?? { archived: false }),
        name: name.trim(),
        unit,
        timedRep,
      });
      onDone();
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
        <label htmlFor={ids.name} className="font-semibold">
          Name
        </label>
        <input
          id={ids.name}
          className={field}
          value={name}
          maxLength={60}
          required
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={ids.unit} className="font-semibold">
            Units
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
        <div>
          <label htmlFor={ids.timed} className="font-semibold">
            Rep time is the
          </label>
          <select
            id={ids.timed}
            className={field}
            value={timedRep}
            onChange={(e) => {
              const v = TIMED_REPS.find((t) => t === e.target.value);
              if (v) setTimedRep(v);
            }}
          >
            {TIMED_REPS.map((t) => (
              <option key={t} value={t}>
                {TIMED_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !name.trim()}>
          {busy ? 'Saving…' : submitLabel}
        </Button>
        <Button kind="quiet" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function AthletesSection() {
  const data = useAppData();
  const { save } = useData();
  const heading = useId();
  const [editing, setEditing] = useState<string | null>(null); // an athlete id, or 'new' for the add form;
  const [error, setError] = useState<string | null>(null);
  const all = sortAthletes(data.athletes);
  const active = all.filter((a) => !a.data.archived);

  async function update(a: Rec<Athlete>, patch: Partial<Athlete>) {
    setError(null);
    try {
      await save('athlete', a.id, { ...a.data, ...patch });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Saving failed. Try again.');
    }
  }

  /** Swap with the neighbour, writing explicit positions for everyone shown. */
  async function move(index: number, by: -1 | 1) {
    const order = [...active];
    const [item] = order.splice(index, 1);
    if (!item) return;
    order.splice(index + by, 0, item);
    for (const [i, a] of order.entries()) {
      if (a.data.order !== i) await update(a, { order: i });
    }
  }

  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <h2 id={heading} className="text-lead font-semibold">
        Athletes
      </h2>
      <ul className="divide-y divide-hairline rounded-lg bg-surface">
        {all.map((a) => {
          const i = active.findIndex((x) => x.id === a.id);
          return (
            <li key={a.id} className="flex flex-col gap-2 px-4 py-3">
              {editing === a.id ? (
                <AthleteForm
                  initial={a}
                  submitLabel="Save"
                  onDone={() => {
                    setEditing(null);
                  }}
                />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      {a.data.name}
                      {a.data.archived && (
                        <span className="font-normal text-iron-2"> (archived)</span>
                      )}
                    </p>
                    <p className="text-small text-iron-2">
                      {a.data.unit} · times the {a.data.timedRep} rep
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {!a.data.archived && i > 0 && (
                      <Button
                        kind="quiet"
                        aria-label={`Move ${a.data.name} earlier`}
                        onClick={() => void move(i, -1)}
                      >
                        ↑
                      </Button>
                    )}
                    {!a.data.archived && i < active.length - 1 && (
                      <Button
                        kind="quiet"
                        aria-label={`Move ${a.data.name} later`}
                        onClick={() => void move(i, 1)}
                      >
                        ↓
                      </Button>
                    )}
                    <Button
                      kind="quiet"
                      onClick={() => {
                        setEditing(a.id);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      kind="subtle"
                      onClick={() => void update(a, { archived: !a.data.archived })}
                    >
                      {a.data.archived ? 'Restore' : 'Archive'}
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
        {all.length === 0 && <li className="px-4 py-3 text-iron-2">No athletes yet.</li>}
      </ul>
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
      {editing === 'new' ? (
        <AthleteForm
          initial={null}
          submitLabel="Add athlete"
          onDone={() => {
            setEditing(null);
          }}
        />
      ) : (
        <div>
          <Button
            onClick={() => {
              setEditing('new');
            }}
          >
            Add athlete
          </Button>
        </div>
      )}
    </section>
  );
}
