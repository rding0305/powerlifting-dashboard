/**
 * The block as an editing grid (coach, 2026-12-05): a table per day number with the weeks side by
 * side, so a progression can be planned across weeks without switching. Tapping a cell opens the
 * same exercise form as the week list, under that day's table.
 */
import { useId } from 'react';
import type { Rec } from '../../app/dataContext';
import { Button } from '../../app/ui';
import { formatDay } from '../../lib/dates';
import { editGrid, type EditGridCell } from '../../lib/planViews';
import type { Block, Exercise, PlannedDay } from '../../lib/schemas';
import { FillButton } from './FillForm';
import { NewExercise } from './NewExercise';
import { PrescriptionForm } from './PrescriptionForm';
import { field } from './shared';

export function WeekGrid({
  block,
  unit,
  names,
  exercises,
  lastFor,
  loggedWeeks,
  editing,
  setEditing,
  onDayChange,
  onAddDay,
}: {
  block: Block;
  unit: 'lb' | 'kg';
  names: Map<string, string>;
  exercises: Rec<Exercise>[];
  /** The last logged sets of an exercise before a day, as text, or null. */
  lastFor: (d: PlannedDay) => (exerciseId: string) => string | null;
  /** Weeks with a logged session (shown with a dot). */
  loggedWeeks: ReadonlySet<number>;
  /** The one open exercise form in the whole block (`week-day:id` or `week-day:new`), or null. */
  editing: string | null;
  setEditing: (key: string | null) => void;
  onDayChange: (day: PlannedDay) => void;
  /** Add day `day` to week `week` (a week without it yet). */
  onAddDay: (week: number, day: number) => void;
}) {
  const days = editGrid(block, names, unit);
  if (days.length === 0) return <p className="text-iron-2">No days planned yet.</p>;
  return (
    <>
      {days.map((d) => (
        <GridDay
          key={d.day}
          dayNumber={d.day}
          weeks={d.weeks}
          rows={d.rows}
          unit={unit}
          exercises={exercises}
          names={names}
          lastFor={lastFor}
          loggedWeeks={loggedWeeks}
          editing={editing}
          setEditing={setEditing}
          onDayChange={onDayChange}
          onAddDay={onAddDay}
        />
      ))}
    </>
  );
}

function GridDay({
  dayNumber,
  weeks,
  rows,
  unit,
  exercises,
  names,
  lastFor,
  loggedWeeks,
  editing,
  setEditing,
  onDayChange,
  onAddDay,
}: {
  dayNumber: number;
  weeks: { week: number; planned: PlannedDay | null }[];
  rows: { label: string; cells: EditGridCell[] }[];
  unit: 'lb' | 'kg';
  exercises: Rec<Exercise>[];
  names: Map<string, string>;
  lastFor: (d: PlannedDay) => (exerciseId: string) => string | null;
  loggedWeeks: ReadonlySet<number>;
  editing: string | null;
  setEditing: (key: string | null) => void;
  onDayChange: (day: PlannedDay) => void;
  onAddDay: (week: number, day: number) => void;
}) {
  const headingId = useId();
  const dateId = useId();
  const formHeadingId = useId();
  const keyOf = (week: number, id: string) => `${String(week)}-${String(dayNumber)}:${id}`;
  // The open form, when it belongs to this day.
  const open = weeks.flatMap(({ week, planned }) => {
    if (!planned || !editing?.startsWith(keyOf(week, ''))) return [];
    const id = editing.slice(keyOf(week, '').length);
    const item = id === 'new' ? null : (planned.items.find((x) => x.id === id) ?? null);
    return id === 'new' || item ? [{ week, planned, item }] : [];
  })[0];
  const nameOf = (id: string) => names.get(id) ?? 'Unknown exercise';

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-lg bg-surface p-4">
      <h2 id={headingId} className="text-lead font-semibold">
        Day {dayNumber}
      </h2>
      <div className="-mx-4 overflow-x-auto px-4">
        <table className="border-separate border-spacing-1 text-small">
          <caption className="sr-only">Day {dayNumber}, weeks side by side</caption>
          <thead>
            <tr className="text-iron-2">
              <th
                scope="col"
                className="sticky left-0 z-[1] bg-surface pr-2 text-left align-top font-normal"
              >
                Exercise
              </th>
              {weeks.map(({ week, planned }) => (
                <th
                  key={week}
                  scope="col"
                  className="min-w-28 px-1 text-left align-top font-normal"
                >
                  <span className="flex items-center gap-1.5 font-semibold text-iron">
                    Week {week}
                    {loggedWeeks.has(week) && (
                      <span className="size-2 rounded-full bg-plate-green">
                        <span className="sr-only">, has logged sessions</span>
                      </span>
                    )}
                  </span>
                  {planned ? (
                    <>
                      <label htmlFor={`${dateId}-${String(week)}`} className="sr-only">
                        Date of week {week} day {dayNumber}
                      </label>
                      <input
                        id={`${dateId}-${String(week)}`}
                        type="date"
                        className={`${field} w-auto px-2 text-small`}
                        value={planned.date ?? ''}
                        onChange={(e) => {
                          const rest = { ...planned };
                          delete rest.date;
                          onDayChange(e.target.value ? { ...rest, date: e.target.value } : rest);
                        }}
                      />
                    </>
                  ) : (
                    <Button
                      kind="quiet"
                      disabled={editing !== null}
                      aria-label={`Add day ${String(dayNumber)} to week ${String(week)}`}
                      onClick={() => {
                        onAddDay(week, dayNumber);
                      }}
                    >
                      Add day
                    </Button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <th
                  scope="row"
                  className="sticky left-0 z-[1] max-w-32 bg-surface py-1 pr-2 text-left align-top font-semibold"
                >
                  {r.label}
                </th>
                {r.cells.map((c) => {
                  const item = c.item;
                  if (!item) {
                    return (
                      <td key={c.week} className="px-1 align-top text-iron-2">
                        –
                      </td>
                    );
                  }
                  const key = keyOf(c.week, item.id);
                  const isOpen = editing === key;
                  return (
                    <td key={c.week} className="align-top">
                      <button
                        type="button"
                        aria-pressed={isOpen}
                        disabled={editing !== null && !isOpen}
                        aria-label={`Week ${String(c.week)}: ${c.other ?? r.label}, ${c.text}${c.change ? `, ${c.change} on the week before` : ''}. Edit`}
                        onClick={() => {
                          setEditing(isOpen ? null : key);
                        }}
                        className={`flex min-h-11 w-full flex-col items-start rounded-md border px-2 py-1 text-left ${
                          isOpen ? 'border-iron ring-1 ring-iron' : 'border-hairline'
                        } disabled:opacity-60`}
                      >
                        {c.other && <span className="text-iron-2">{c.other}</span>}
                        <span className="scoreboard whitespace-nowrap text-iron">{c.text}</span>
                        {c.change && (
                          <span
                            className={
                              c.change.startsWith('+') ? 'text-plate-green' : 'text-iron-2'
                            }
                          >
                            {c.change}
                          </span>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <th scope="row" className="sticky left-0 z-[1] bg-surface pr-2 text-left">
                <span className="sr-only">Add</span>
              </th>
              {weeks.map(({ week, planned }) => (
                <td key={week} className="align-top">
                  {planned ? (
                    <Button
                      kind="quiet"
                      disabled={editing !== null}
                      aria-label={`Add an exercise to week ${String(week)} day ${String(dayNumber)}`}
                      onClick={() => {
                        setEditing(keyOf(week, 'new'));
                      }}
                    >
                      Add
                    </Button>
                  ) : (
                    <span className="px-1 text-iron-2">–</span>
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      {open && (
        <div role="group" aria-labelledby={formHeadingId} className="flex flex-col gap-2">
          <h3 id={formHeadingId} className="font-semibold">
            Week {open.week}
            {open.planned.date ? `, ${formatDay(open.planned.date)}` : ''}:{' '}
            {open.item ? nameOf(open.item.exerciseId) : 'new exercise'}
          </h3>
          {open.item ? (
            <PrescriptionForm
              key={editing}
              initial={open.item}
              unit={unit}
              exercises={exercises}
              lastFor={lastFor(open.planned)}
              onDone={(next) => {
                if (next) {
                  onDayChange({
                    ...open.planned,
                    items: open.planned.items.map((x) => (x.id === open.item?.id ? next : x)),
                  });
                }
                setEditing(null);
              }}
            />
          ) : (
            <NewExercise
              key={editing}
              unit={unit}
              exercises={exercises}
              lastFor={lastFor(open.planned)}
              onDone={(lines) => {
                if (lines) {
                  onDayChange({ ...open.planned, items: [...open.planned.items, ...lines] });
                }
                setEditing(null);
              }}
            />
          )}
          {open.item && (
            <FillButton
              onClick={() => {
                if (open.item) setEditing(keyOf(open.week, `fill:${open.item.id}`));
              }}
            />
          )}
          {open.item && (
            <div>
              <Button
                kind="subtle"
                onClick={() => {
                  onDayChange({
                    ...open.planned,
                    items: open.planned.items.filter((x) => x.id !== open.item?.id),
                  });
                  setEditing(null);
                }}
              >
                Remove from week {open.week}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
