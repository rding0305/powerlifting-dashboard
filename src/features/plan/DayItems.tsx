/**
 * One planned day's exercises: edit, add, remove and reorder. Used by the block editor's day
 * card and by Today's "Change this day's plan". Changes go to the caller; nothing is saved here.
 */
import type { Rec } from '../../app/dataContext';
import { Button } from '../../app/ui';
import type { Exercise, PlannedDay } from '../../lib/schemas';
import { prescriptionText } from '../../lib/today';
import { FillButton } from './FillForm';
import { NewExercise } from './NewExercise';
import { LastLogged, PrescriptionForm } from './PrescriptionForm';

export function DayItems({
  day,
  unit,
  names,
  exercises,
  lastFor,
  onChange,
  editing,
  setEditing,
  locked,
  onFill,
}: {
  day: PlannedDay;
  unit: 'lb' | 'kg';
  names: Map<string, string>;
  exercises: Rec<Exercise>[];
  /** The last logged sets of an exercise before this day, as text, or null. */
  lastFor: (exerciseId: string) => string | null;
  onChange: (day: PlannedDay) => void;
  /** This day's open form: a line's id, `new`, or null. */
  editing: string | null;
  setEditing: (id: string | null) => void;
  /** A form is open somewhere (here or on another day), so no other can open. */
  locked: boolean;
  /** Offers "Fill across weeks" under a line being edited; left off where it doesn't apply. */
  onFill?: (lineId: string) => void;
}) {
  const move = (i: number, by: -1 | 1) => {
    const items = [...day.items];
    const [item] = items.splice(i, 1);
    if (!item) return;
    items.splice(i + by, 0, item);
    onChange({ ...day, items });
  };
  return (
    <>
      <ol className="flex flex-col divide-y divide-hairline">
        {day.items.map((p, i) => (
          <li key={p.id} className="py-2">
            {editing === p.id ? (
              <div className="flex flex-col gap-2">
                <PrescriptionForm
                  initial={p}
                  unit={unit}
                  exercises={exercises}
                  lastFor={lastFor}
                  onDone={(next) => {
                    if (next)
                      onChange({ ...day, items: day.items.map((x) => (x.id === p.id ? next : x)) });
                    setEditing(null);
                  }}
                />
                {onFill && (
                  <FillButton
                    onClick={() => {
                      onFill(p.id);
                    }}
                  />
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{names.get(p.exerciseId) ?? 'Unknown exercise'}</p>
                  <p className="scoreboard">{prescriptionText(p)}</p>
                  {p.note && <p className="text-small text-iron-2">{p.note}</p>}
                  <LastLogged text={lastFor(p.exerciseId)} />
                </div>
                <div className="flex gap-1">
                  {i > 0 && (
                    <Button
                      kind="quiet"
                      aria-label={`Move ${names.get(p.exerciseId) ?? 'exercise'} up`}
                      onClick={() => {
                        move(i, -1);
                      }}
                    >
                      ↑
                    </Button>
                  )}
                  {i < day.items.length - 1 && (
                    <Button
                      kind="quiet"
                      aria-label={`Move ${names.get(p.exerciseId) ?? 'exercise'} down`}
                      onClick={() => {
                        move(i, 1);
                      }}
                    >
                      ↓
                    </Button>
                  )}
                  <Button
                    kind="quiet"
                    disabled={locked}
                    onClick={() => {
                      setEditing(p.id);
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    kind="subtle"
                    onClick={() => {
                      onChange({ ...day, items: day.items.filter((x) => x.id !== p.id) });
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
      {editing === 'new' ? (
        <NewExercise
          unit={unit}
          exercises={exercises}
          lastFor={lastFor}
          onDone={(lines) => {
            if (lines) onChange({ ...day, items: [...day.items, ...lines] });
            setEditing(null);
          }}
        />
      ) : (
        <div>
          <Button
            kind="quiet"
            disabled={locked}
            onClick={() => {
              setEditing('new');
            }}
          >
            Add exercise
          </Button>
        </div>
      )}
    </>
  );
}
