/**
 * Plan: the selected athlete's blocks, newest first, and starting a new one: blank, or a copy of
 * one of their blocks moved to new dates (coach, 2026-12-24).
 */
import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ApiError } from '../../app/api';
import { useAthlete } from '../../app/athleteContext';
import { useAppData, useData } from '../../app/dataContext';
import { NumberInput } from '../../app/NumberInput';
import { Segmented } from '../../app/Segmented';
import { hasUnsavedChanges } from '../../app/blockDraftStore';
import { Button, Page, Problem } from '../../app/ui';
import { formatDay, todayIn } from '../../lib/dates';
import { blockEnd, nextBlockFrom } from '../../lib/planEdit';
import { BLOCK_TYPES, type Block } from '../../lib/schemas';
import { ParkingLot } from './ParkingLot';
import { field, newId, STATUS_LABEL, TYPE_LABEL } from './shared';

export function PlanPage() {
  const { selected } = useAthlete();
  const data = useAppData();
  const [creating, setCreating] = useState(false);
  if (!selected) {
    return (
      <Page title="Plan">
        <p className="text-iron-2">Add an athlete in More to plan their training.</p>
      </Page>
    );
  }
  const blocks = data.blocks
    .filter((b) => b.data.athleteId === selected.id)
    .sort((a, b) => b.data.startDate.localeCompare(a.data.startDate));

  return (
    <Page
      title="Plan"
      actions={
        !creating && (
          <Button
            kind="quiet"
            onClick={() => {
              setCreating(true);
            }}
          >
            New block
          </Button>
        )
      }
    >
      {creating && (
        <NewBlockForm
          athleteId={selected.id}
          blocks={blocks}
          onCancel={() => {
            setCreating(false);
          }}
        />
      )}
      <ul className="divide-y divide-hairline rounded-lg bg-surface">
        {blocks.map((b) => (
          <li key={b.id}>
            <Link
              to={`/plan/${b.id}`}
              className="flex min-h-14 items-center justify-between gap-3 px-4 py-3"
            >
              <span>
                <span className="block font-semibold">{b.data.name}</span>
                <span className="text-small text-iron-2">
                  {TYPE_LABEL[b.data.type]} · {String(b.data.weeks)}{' '}
                  {b.data.weeks === 1 ? 'week' : 'weeks'} · from {formatDay(b.data.startDate)}
                </span>
                {hasUnsavedChanges(b.id, b.data) && (
                  <span className="block text-small font-semibold text-iron">
                    Changes not saved yet
                  </span>
                )}
              </span>
              <span
                className={`shrink-0 text-small font-semibold ${
                  b.data.status === 'active' ? 'text-plate-green' : 'text-iron-2'
                }`}
              >
                {STATUS_LABEL[b.data.status]}
              </span>
            </Link>
          </li>
        ))}
        {blocks.length === 0 && <li className="px-4 py-3 text-iron-2">No blocks yet.</li>}
      </ul>
      <ParkingLot athleteId={selected.id} />
    </Page>
  );
}

type StartWith = 'blank' | 'copy';
const START_WITH = [
  ['blank', 'Blank'],
  ['copy', 'Copy a block'],
] as const;

/**
 * A blank block takes nothing from an earlier one: its length is asked for, not guessed. Copying
 * suggests the copied block's type and the day after it ends; a type or date the coach picked
 * stays whichever way the block starts.
 */
function NewBlockForm({
  athleteId,
  blocks,
  onCancel,
}: {
  athleteId: string;
  /** The athlete's blocks, newest first. */
  blocks: { id: string; data: Block }[];
  onCancel: () => void;
}) {
  const { save } = useData();
  const navigate = useNavigate();
  const ids = {
    name: useId(),
    type: useId(),
    start: useId(),
    weeks: useId(),
    days: useId(),
    from: useId(),
    fromHelp: useId(),
  };
  const [startWith, setStartWith] = useState<StartWith>('blank');
  const [copyId, setCopyId] = useState(blocks[0]?.id ?? '');
  const copied = startWith === 'copy' ? blocks.find((b) => b.id === copyId)?.data : undefined;
  const [name, setName] = useState('');
  const [pickedType, setPickedType] = useState<Block['type'] | null>(null);
  const [pickedStart, setPickedStart] = useState<string | null>(null);
  const type = pickedType ?? copied?.type ?? 'strength';
  const start = pickedStart ?? (copied ? blockEnd(copied) : todayIn(new Date()));
  const [weeks, setWeeks] = useState<number | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setError(null);
    if (!name.trim()) {
      setError('Give the block a name.');
      return;
    }
    let block: Block;
    if (copied) {
      block = { ...nextBlockFrom(copied, name.trim(), start, newId), type };
    } else {
      if (!weeks || !days || weeks > 20 || days > 7) {
        setError('Weeks must be 1–20 and days per week 1–7.');
        return;
      }
      block = {
        athleteId,
        name: name.trim(),
        type,
        startDate: start,
        weeks,
        daysPerWeek: days,
        status: 'draft',
        days: [],
      };
    }
    setBusy(true);
    try {
      const id = await save('block', undefined, block);
      await navigate(`/plan/${id}?view=edit`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Saving failed. Try again.');
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4 rounded-lg bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <h2 className="text-lead font-semibold">New block</h2>
      {blocks.length > 0 && (
        <Segmented
          label="Start with"
          hideLabel={false}
          options={START_WITH}
          value={startWith}
          onChange={setStartWith}
        />
      )}
      {copied && (
        <div>
          <label htmlFor={ids.from} className="font-semibold">
            Block to copy
          </label>
          <select
            id={ids.from}
            className={field}
            aria-describedby={ids.fromHelp}
            value={copyId}
            onChange={(e) => {
              setCopyId(e.target.value);
            }}
          >
            {blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.data.name}, from {formatDay(b.data.startDate)}
              </option>
            ))}
          </select>
          <p id={ids.fromHelp} className="mt-1 text-small text-iron-2">
            Copies all {copied.weeks === 1 ? '1 week' : `${String(copied.weeks)} weeks`}: exercises,
            sets, reps, weights, RPE and notes. Dates move to the new start, and the original stays
            as it is.
          </p>
          {copied.days.every((d) => d.items.length === 0) && (
            <Problem>{copied.name} has no exercises yet, so the copy will be empty too.</Problem>
          )}
        </div>
      )}
      <div>
        <label htmlFor={ids.name} className="font-semibold">
          Name
        </label>
        <input
          id={ids.name}
          className={field}
          maxLength={60}
          value={name}
          placeholder="Mesocycle 5"
          onChange={(e) => {
            setName(e.target.value);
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
            value={type}
            onChange={(e) => {
              const t = BLOCK_TYPES.find((x) => x === e.target.value);
              if (t) setPickedType(t);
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
          <label htmlFor={ids.start} className="font-semibold">
            Starts
          </label>
          <input
            id={ids.start}
            type="date"
            className={field}
            value={start}
            onChange={(e) => {
              if (e.target.value) setPickedStart(e.target.value);
            }}
          />
        </div>
      </div>
      {!copied && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={ids.weeks} className="font-semibold">
              Weeks
            </label>
            <NumberInput
              id={ids.weeks}
              integer
              className={field}
              value={weeks}
              onValue={setWeeks}
            />
          </div>
          <div>
            <label htmlFor={ids.days} className="font-semibold">
              Days per week
            </label>
            <NumberInput id={ids.days} integer className={field} value={days} onValue={setDays} />
          </div>
        </div>
      )}
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create block'}
        </Button>
        <Button kind="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
