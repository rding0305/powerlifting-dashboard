/**
 * Change one planned day's exercises from Today (too much volume, a missing machine): the same
 * exercise list as the block editor, for this day only. Saved on the block in one write; later
 * weeks keep their plan.
 */
import { useMemo, useState } from 'react';
import { useAppData, useData } from '../../app/dataContext';
import { Button, Problem } from '../../app/ui';
import { setDay } from '../../lib/planEdit';
import { blockSchema, type PlannedDay } from '../../lib/schemas';
import type { PlannedRef } from '../../lib/today';
import { DayItems } from '../plan/DayItems';
import { lastLoggedText } from '../plan/shared';
import { saveError } from './shared';

export function DayPlanEditor({
  refDay,
  unit,
  onClose,
}: {
  refDay: PlannedRef;
  unit: 'lb' | 'kg';
  onClose: () => void;
}) {
  const data = useAppData();
  const { save } = useData();
  const { blockId, block, day } = refDay;
  const [items, setItems] = useState<PlannedDay['items']>(day.items);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const exercises = useMemo(
    () => [...data.exercises].sort((a, b) => a.data.name.localeCompare(b.data.name)),
    [data.exercises],
  );
  const names = useMemo(
    () => new Map(data.exercises.map((e) => [e.id, e.data.name])),
    [data.exercises],
  );
  const dirty = JSON.stringify(items) !== JSON.stringify(day.items);

  async function submit() {
    setError(null);
    // Only the exercises change: the day keeps the date and skip it has now.
    const parsed = blockSchema.safeParse(setDay(block, { ...day, items }));
    if (!parsed.success) {
      setError('Some numbers are missing or out of range. Check each exercise.');
      return;
    }
    setBusy(true);
    try {
      await save('block', blockId, parsed.data);
      onClose();
    } catch (e) {
      setError(saveError(e));
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="Change this day’s plan"
      className="flex flex-col gap-3 rounded-lg bg-surface p-4"
    >
      <p className="text-small text-iron-2">
        Only this day changes. To change later weeks too, use Edit in Plan.
      </p>
      <DayItems
        day={{ ...day, items }}
        unit={unit}
        names={names}
        exercises={exercises}
        lastFor={lastLoggedText(
          data.sessions,
          { id: blockId, athleteId: block.athleteId, startDate: block.startDate },
          day,
          unit,
        )}
        onChange={(next) => {
          setItems(next.items);
        }}
        editing={editing}
        setEditing={setEditing}
        locked={editing !== null}
      />
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
      <div role="status" aria-live="polite" className="empty:sr-only">
        {editing !== null ? (
          <p className="text-iron-2">Finish the open exercise to save.</p>
        ) : (
          dirty && <p className="text-iron-2">Unsaved changes.</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !dirty || editing !== null} onClick={() => void submit()}>
          {busy ? 'Saving…' : 'Save plan'}
        </Button>
        <Button kind="quiet" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
