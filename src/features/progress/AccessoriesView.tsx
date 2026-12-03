/**
 * Progress → Accessories: one accessory at a time. Each session's estimated max (Epley on its
 * best set of 10 reps or fewer) as a line, and the sessions themselves with the set behind it.
 */
import { useMemo, useState } from 'react';
import { useAthlete } from '../../app/athleteContext';
import { LineChart } from '../../app/charts/LineChart';
import { useAppData } from '../../app/dataContext';
import { Segmented } from '../../app/Segmented';
import { accessoryHistory, accessoryOptions, type AccessorySession } from '../../lib/accessories';
import { todayIn } from '../../lib/dates';
import { addDays } from '../../lib/days';
import type { Exercise } from '../../lib/schemas';
import { enteredText } from '../../lib/units';

type Range = '12w' | '6m' | '1y' | 'all';
const RANGES = [
  ['12w', '12 weeks'],
  ['6m', '6 months'],
  ['1y', '1 year'],
  ['all', 'All'],
] as const;
const RANGE_DAYS: Record<Exclude<Range, 'all'>, number> = { '12w': 83, '6m': 182, '1y': 364 };

const short = (date: string) =>
  new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${num(Math.abs(n))}`;

export function AccessoriesView() {
  const { selected } = useAthlete();
  const data = useAppData();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [range, setRange] = useState<Range>('1y');
  const today = todayIn(new Date());
  const unit = selected?.data.unit ?? 'lb';
  const exercises = useMemo(
    () => new Map<string, Exercise>(data.exercises.map((e) => [e.id, e.data])),
    [data.exercises],
  );
  const sessions = useMemo(
    () => data.sessions.filter((s) => s.data.athleteId === selected?.id).map((s) => s.data),
    [data.sessions, selected?.id],
  );
  const options = useMemo(() => accessoryOptions(sessions, exercises), [sessions, exercises]);
  const chosen = options.find((o) => o.id === chosenId) ?? options[0] ?? null;
  const history = useMemo(
    () => (chosen ? accessoryHistory(sessions, chosen.id, exercises, unit) : []),
    [sessions, chosen, exercises, unit],
  );

  if (!selected) return <p className="text-iron-2">Add an athlete in More to see progress.</p>;
  if (!chosen) {
    return (
      <p className="text-iron-2">
        No accessory sets logged yet. Each accessory shows here once a set of it is logged.
      </p>
    );
  }

  const exercise = exercises.get(chosen.id);
  const bodyweight = exercise?.loadType === 'bodyweight';
  const perHand = exercise?.loadType === 'dumbbell' ? ', per hand' : '';
  const from = range === 'all' ? (history[0]?.date ?? today) : addDays(today, -RANGE_DAYS[range]);
  const shown = history.filter((p) => p.date >= from);
  const estimated = shown.filter((p) => p.estimate !== null);
  const latest = estimated.at(-1) ?? null;
  const firstEst = estimated[0] ?? null;
  const topText = (p: AccessorySession) => {
    const load =
      p.top.load === null
        ? 'Bodyweight'
        : `${bodyweight ? '+' : ''}${enteredText(p.top.load, unit)}`;
    return `${load} × ${String(p.top.reps)}`;
  };

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-3">
        <label className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">Exercise</span>
          <select
            className="min-h-11 max-w-full rounded-md border border-iron-2 bg-surface px-3"
            value={chosen.id}
            onChange={(e) => {
              setChosenId(e.target.value);
            }}
          >
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} (last {short(o.last)})
              </option>
            ))}
          </select>
        </label>
        <Segmented label="Range" options={RANGES} value={range} onChange={setRange} />
      </div>

      <section aria-label="Latest estimate" className="flex flex-col gap-1">
        {bodyweight ? (
          <p className="text-iron-2">
            Bodyweight work has no estimated max. The sessions below show each day’s best set.
          </p>
        ) : latest && latest.estimate !== null ? (
          <p>
            <span className="scoreboard text-title font-semibold">
              {num(latest.estimate)} {unit}
            </span>{' '}
            <span className="text-iron-2">
              estimated max{perHand} on {short(latest.date)}
              {firstEst && firstEst !== latest && firstEst.estimate !== null
                ? `, ${signed(latest.estimate - firstEst.estimate)} since ${short(firstEst.date)}`
                : ''}
            </span>
          </p>
        ) : (
          <p className="text-iron-2">
            No set of 10 reps or fewer in this range, so no estimate. The sessions below show each
            day’s best set.
          </p>
        )}
      </section>

      {!bodyweight && (
        <div className="flex flex-col gap-2">
          <LineChart
            title={`${chosen.name}: estimated max (${unit}${perHand})`}
            dates={shown.map((p) => p.date)}
            format={num}
            series={[
              {
                id: chosen.id,
                label: chosen.name,
                slot: 1,
                values: shown.map((p) => p.estimate),
              },
            ]}
            empty="No set of 10 reps or fewer in this range."
          />
          <p className="text-small text-iron-2">
            Each session’s best set of 10 reps or fewer, as weight × (1 + reps ÷ 30). It folds
            weight and reps into one number, so 110 × 9 and 115 × 6 can be compared. Most accessory
            sets stop short of failure, so it reads below a true max: follow the trend, not the
            number.
          </p>
        </div>
      )}

      <section aria-labelledby="acc-sessions-h" className="flex flex-col gap-2">
        <h2 id="acc-sessions-h" className="font-semibold">
          Sessions
        </h2>
        {shown.length === 0 ? (
          <p className="text-iron-2">
            No {chosen.name} in this range. It was last done on {short(chosen.last)}.
          </p>
        ) : (
          <ul
            aria-labelledby="acc-sessions-h"
            className="divide-y divide-hairline rounded-lg bg-surface"
          >
            {[...shown]
              .reverse()
              .slice(0, 12)
              .map((p) => (
                <li key={p.date} className="flex items-baseline justify-between gap-3 px-4 py-3">
                  <span>
                    <span className="font-semibold">{short(p.date)}</span>
                    <span className="block text-small text-iron-2">
                      Best set {topText(p)}, {p.sets} {p.sets === 1 ? 'set' : 'sets'}
                    </span>
                  </span>
                  {p.estimate === null ? (
                    <span className="text-small text-iron-2">No estimate</span>
                  ) : (
                    <span className="scoreboard text-lead">
                      {num(p.estimate)} {unit}
                    </span>
                  )}
                </li>
              ))}
          </ul>
        )}
      </section>
    </div>
  );
}
