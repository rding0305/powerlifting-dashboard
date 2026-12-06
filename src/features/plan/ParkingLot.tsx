/**
 * The parking lot (coach, 2026-12-06): training ideas saved for a later block, so an idea that
 * comes up mid-block is written down instead of changing the plan. Six weeks on the list marks
 * one ready to consider; marking it tried or dropped moves it to a quiet list below.
 */
import { useId, useState } from 'react';
import { ApiError } from '../../app/api';
import { useAppData, useData, type Rec } from '../../app/dataContext';
import { Button, Problem } from '../../app/ui';
import { formatDay, todayIn } from '../../lib/dates';
import { isReady, parkedFor } from '../../lib/ideas';
import type { Idea } from '../../lib/schemas';
import { field } from './shared';

const DECIDED_LABEL = { tried: 'Tried', dropped: 'Dropped' } as const;

export function ParkingLot({ athleteId }: { athleteId: string }) {
  const ids = { heading: useId(), add: useId(), decided: useId() };
  const data = useAppData();
  const { save, remove } = useData();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = todayIn(new Date());
  const mine = data.ideas
    .filter((i) => i.data.athleteId === athleteId)
    .sort((a, b) => a.data.createdAt.localeCompare(b.data.createdAt));
  const parked = mine.filter((i) => i.data.status === 'parked');
  const decided = mine
    .filter((i) => i.data.status !== 'parked')
    .sort((a, b) => (b.data.decidedOn ?? '').localeCompare(a.data.decidedOn ?? ''));
  const parkedOn = (i: Rec<Idea>) => todayIn(new Date(i.data.createdAt));

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That didn’t save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const decide = (i: Rec<Idea>, status: 'tried' | 'dropped') =>
    void act(() => save('idea', i.id, { ...i.data, status, decidedOn: today }));

  return (
    <section aria-labelledby={ids.heading} className="flex flex-col gap-3">
      <h2 id={ids.heading} className="text-lead font-semibold">
        Parking lot
      </h2>
      <p className="text-iron-2">
        Ideas to try in a later block, so the plan stays as it is mid-block. One that still seems
        worth doing after six weeks has earned a slot.
      </p>
      {parked.length > 0 ? (
        <ul className="flex flex-col divide-y divide-hairline rounded-lg bg-surface">
          {parked.map((i) => {
            const ready = isReady(parkedOn(i), today);
            return (
              <li key={i.id} className="flex flex-col gap-1 px-4 py-3">
                <p className="whitespace-pre-line">{i.data.text}</p>
                <p
                  className={`text-small ${ready ? 'font-semibold text-plate-green' : 'text-iron-2'}`}
                >
                  {parkedFor(parkedOn(i), today)}
                  {ready ? ', ready to consider' : ''}
                </p>
                <div className="-ml-3 flex gap-1">
                  <Button
                    kind="subtle"
                    aria-label={`Mark tried: ${i.data.text}`}
                    disabled={busy}
                    onClick={() => {
                      decide(i, 'tried');
                    }}
                  >
                    Tried
                  </Button>
                  <Button
                    kind="subtle"
                    aria-label={`Drop: ${i.data.text}`}
                    disabled={busy}
                    onClick={() => {
                      decide(i, 'dropped');
                    }}
                  >
                    Drop
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-iron-2">Nothing parked.</p>
      )}
      <label htmlFor={ids.add} className="font-semibold">
        New idea
      </label>
      <textarea
        id={ids.add}
        rows={2}
        maxLength={500}
        className={`${field} py-2`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      <div>
        <Button
          kind="quiet"
          disabled={busy || !text.trim()}
          onClick={() =>
            void act(async () => {
              await save('idea', undefined, { athleteId, text: text.trim(), status: 'parked' });
              setText('');
            })
          }
        >
          Park it
        </Button>
      </div>
      <div role="alert" className="empty:sr-only">
        {error && <Problem>{error}</Problem>}
      </div>
      {decided.length > 0 && (
        <section aria-labelledby={ids.decided} className="flex flex-col gap-2">
          <h3 id={ids.decided} className="font-semibold">
            Decided
          </h3>
          <ul className="flex flex-col divide-y divide-hairline rounded-lg bg-surface">
            {decided.map((i) => (
              <li key={i.id} className="flex items-start justify-between gap-2 py-1 pl-4">
                <p className="py-2 text-iron-2">
                  <span className="font-semibold text-iron">
                    {i.data.status === 'tried' ? DECIDED_LABEL.tried : DECIDED_LABEL.dropped}
                    {i.data.decidedOn ? ` ${formatDay(i.data.decidedOn)}` : ''}:
                  </span>{' '}
                  {i.data.text}
                </p>
                <Button
                  kind="subtle"
                  aria-label={`Remove idea: ${i.data.text}`}
                  disabled={busy}
                  onClick={() => void act(() => remove('idea', i.id))}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
