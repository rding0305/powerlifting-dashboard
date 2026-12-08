/**
 * Fill one exercise line across weeks (coach, 2026-12-08): phases of sets × reps, a start load and
 * a weekly step, and a list of weeks that is both the preview and the control (step, hold or leave
 * each week). Nothing changes until Fill; then the block's Save writes it like any other edit.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { NumberInput } from '../../app/NumberInput';
import { Button } from '../../app/ui';
import { formatDay } from '../../lib/dates';
import { fillPreview, type FillAction, type FillPlan, type FillWeek } from '../../lib/planFill';
import type { Block, Prescription } from '../../lib/schemas';
import { field } from './shared';

interface PhaseDraft {
  from: number | null;
  sets: number | null;
  reps: number | null;
}

const firstReps = (p: Prescription) =>
  p.reps.kind === 'fixed'
    ? p.reps.n
    : p.reps.kind === 'range'
      ? p.reps.min
      : p.reps.kind === 'perSet'
        ? (p.reps.each[0] ?? 5)
        : 5;

const good = (n: number | null, min: number, max: number): n is number =>
  n !== null && Number.isInteger(n) && n >= min && n <= max;

export function FillForm({
  block,
  week,
  day,
  line,
  name,
  isLogged,
  onFill,
  onCancel,
}: {
  block: Block;
  week: number;
  day: number;
  line: Prescription;
  name: string;
  isLogged: (week: number, day: number) => boolean;
  onFill: (plan: FillPlan) => void;
  onCancel: () => void;
}) {
  const headingId = useId();
  const ids = { through: useId(), start: useId(), step: useId(), phase: useId() };
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // Focus scrolls the form into view, which matters when it opens below a long week.
    heading.current?.focus();
  }, []);
  const weight = line.load.kind === 'weight' ? line.load.weight : null;
  const [through, setThrough] = useState<number | null>(block.weeks);
  const [phases, setPhases] = useState<PhaseDraft[]>([
    { from: week, sets: line.sets, reps: firstReps(line) },
  ]);
  const [start, setStart] = useState<number | null>(weight?.value ?? null);
  const [step, setStep] = useState<number | null>(weight?.unit === 'kg' ? 1 : 2.5);
  const [actions, setActions] = useState<Record<number, FillAction>>({});

  const last = good(through, week, block.weeks) ? through : null;
  // A phase after the first starts later than the one before it and no later than the last week.
  const phasesOk = phases.every(
    (p, i) =>
      good(p.sets, 1, 30) &&
      good(p.reps, 1, 100) &&
      (i === 0 ||
        (good(p.from, week + 1, last ?? block.weeks) && p.from > (phases[i - 1]?.from ?? week))),
  );
  const loadOk = !weight || (start !== null && start >= 0 && step !== null);
  const plan: FillPlan | null =
    last !== null && phasesOk && loadOk
      ? {
          week,
          day,
          prescriptionId: line.id,
          through: last,
          phases: phases.map((p) => ({
            from: p.from ?? week,
            sets: p.sets ?? 1,
            reps: p.reps ?? 1,
          })),
          load: weight && start !== null ? { start, step: step ?? 0 } : null,
          actions,
        }
      : null;
  const rows = plan ? fillPreview(block, plan, isLogged) : [];
  const filled = rows.filter((r) => r.status === 'start' || r.status === 'fill').length;
  const unit = weight?.unit ?? '';
  const stepText = weight ? `Add ${String(step ?? 0)}` : 'Fill';

  const setPhase = (i: number, change: Partial<PhaseDraft>) => {
    setPhases(phases.map((p, k) => (k === i ? { ...p, ...change } : p)));
  };

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-lg border border-iron bg-surface p-4"
    >
      <div>
        <h2 id={headingId} ref={heading} tabIndex={-1} className="text-lead font-semibold">
          Fill {name} across weeks
        </h2>
        <p className="text-small text-iron-2">
          Day {day}, starting from week {week}. Each week adds the step unless you hold or leave it.
          Weeks you leave, logged weeks and weeks without day {day} stay as they are.
        </p>
      </div>

      <div className="w-32">
        <label htmlFor={ids.through} className="font-semibold">
          Through week
        </label>
        <NumberInput
          id={ids.through}
          integer
          className={field}
          value={through}
          onValue={setThrough}
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="font-semibold">Sets × reps</legend>
        {phases.map((p, i) => (
          <div key={i} className="flex flex-wrap items-end gap-2">
            <div className="w-24">
              {i === 0 ? (
                <>
                  <span className="text-small text-iron-2">From week</span>
                  <p className="scoreboard flex min-h-11 items-center">{week}</p>
                </>
              ) : (
                <>
                  <label
                    htmlFor={`${ids.phase}-from-${String(i)}`}
                    className="text-small text-iron-2"
                  >
                    From week
                  </label>
                  <NumberInput
                    id={`${ids.phase}-from-${String(i)}`}
                    integer
                    className={field}
                    value={p.from}
                    onValue={(v) => {
                      setPhase(i, { from: v });
                    }}
                  />
                </>
              )}
            </div>
            <div className="w-20">
              <label htmlFor={`${ids.phase}-sets-${String(i)}`} className="text-small text-iron-2">
                Sets
              </label>
              <NumberInput
                id={`${ids.phase}-sets-${String(i)}`}
                integer
                className={field}
                value={p.sets}
                onValue={(v) => {
                  setPhase(i, { sets: v });
                }}
              />
            </div>
            <div className="w-20">
              <label htmlFor={`${ids.phase}-reps-${String(i)}`} className="text-small text-iron-2">
                Reps
              </label>
              <NumberInput
                id={`${ids.phase}-reps-${String(i)}`}
                integer
                className={field}
                value={p.reps}
                onValue={(v) => {
                  setPhase(i, { reps: v });
                }}
              />
            </div>
            {i > 0 && (
              <Button
                kind="subtle"
                aria-label={`Remove the phase from week ${String(p.from ?? '')}`}
                onClick={() => {
                  setPhases(phases.filter((_, k) => k !== i));
                }}
              >
                Remove
              </Button>
            )}
          </div>
        ))}
        {phases.length < 6 && (
          <div>
            <Button
              kind="quiet"
              className="border border-hairline"
              onClick={() => {
                const prev = phases[phases.length - 1];
                setPhases([
                  ...phases,
                  {
                    from: null,
                    sets: prev?.sets ?? line.sets,
                    reps: prev?.reps ?? firstReps(line),
                  },
                ]);
              }}
            >
              Add a phase
            </Button>
          </div>
        )}
      </fieldset>

      {weight ? (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor={ids.start} className="font-semibold">
              Week {week} load ({unit})
            </label>
            <NumberInput id={ids.start} className={field} value={start} onValue={setStart} />
          </div>
          <div>
            <label htmlFor={ids.step} className="font-semibold">
              Step a week ({unit})
            </label>
            <NumberInput id={ids.step} className={field} value={step} onValue={setStep} />
          </div>
        </div>
      ) : (
        <p className="text-small text-iron-2">
          This line’s load isn’t one weight, so each week keeps its own load; only sets and reps are
          filled.
        </p>
      )}

      {plan ? (
        <ol aria-label="Weeks" className="flex flex-col divide-y divide-hairline">
          {rows.map((r) => (
            <WeekRow
              key={r.week}
              row={r}
              day={day}
              unit={unit}
              stepText={stepText}
              canHold={weight !== null}
              onAction={(a) => {
                setActions({ ...actions, [r.week]: a });
              }}
            />
          ))}
        </ol>
      ) : (
        <p className="text-small text-iron-2">
          {last === null
            ? `Through week is a week from ${String(week)} to ${String(block.weeks)}.`
            : !phasesOk
              ? `Each phase needs sets and reps, and a later phase starts after the one before it, by week ${String(last)}.`
              : `Fill in week ${String(week)}’s load.`}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          disabled={!plan || filled === 0}
          onClick={() => {
            if (plan) onFill(plan);
          }}
        >
          Fill {filled} {filled === 1 ? 'week' : 'weeks'}
        </Button>
        <Button kind="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function WeekRow({
  row,
  day,
  unit,
  stepText,
  canHold,
  onAction,
}: {
  row: FillWeek;
  day: number;
  unit: string;
  stepText: string;
  canHold: boolean;
  onAction: (a: FillAction) => void;
}) {
  const selectId = useId();
  const result =
    row.sets !== null && row.reps !== null
      ? `${String(row.sets)} × ${String(row.reps)}${row.load !== null ? ` @ ${String(row.load)} ${unit}` : ''}`
      : null;
  const locked =
    row.status === 'logged'
      ? 'Logged, stays as is'
      : row.status === 'noDay'
        ? `No day ${String(day)} this week`
        : null;
  return (
    <li className="flex min-h-11 items-start justify-between gap-3 py-2">
      <div className="flex flex-col">
        <span className="font-semibold">Week {row.week}</span>
        {row.date && <span className="text-small text-iron-2">{formatDay(row.date)}</span>}
        <span className={`scoreboard ${result ? 'text-iron' : 'text-iron-2'}`}>
          {locked ?? result ?? 'Stays as is'}
        </span>
      </div>
      {row.status === 'start' ? (
        <span className="pt-0.5 text-small text-iron-2">Start</span>
      ) : (
        !locked && (
          <div>
            <label htmlFor={selectId} className="sr-only">
              Week {row.week}
            </label>
            <select
              id={selectId}
              className={`${field} mt-0 w-auto`}
              value={row.action}
              onChange={(e) => {
                const a = (['step', 'hold', 'leave'] as const).find((x) => x === e.target.value);
                if (a) onAction(a);
              }}
            >
              <option value="step">{stepText}</option>
              {canHold && <option value="hold">Hold</option>}
              <option value="leave">Leave as is</option>
            </select>
          </div>
        )
      )}
    </li>
  );
}

/** Opens the fill for the line being edited; changes not yet Done in its form are dropped. */
export function FillButton({ onClick }: { onClick: () => void }) {
  return (
    <div>
      <Button kind="quiet" className="border border-hairline" onClick={onClick}>
        Fill across weeks
      </Button>
      <p className="mt-1 text-small text-iron-2">
        Sets this line in later weeks: sets × reps, load and a weekly step. Starts from the line as
        planned, without changes not yet done here.
      </p>
    </div>
  );
}
