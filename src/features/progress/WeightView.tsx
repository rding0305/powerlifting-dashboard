/**
 * Progress → Weight: everyone's bodyweight on one chart. Choose people, range, daily or 7-day
 * average, lb or kg, and weight or % change since the start of the range. Each person keeps one
 * colour whoever else is shown.
 */
import { useMemo, useState } from 'react';
import { useAthlete } from '../../app/athleteContext';
import { LineChart } from '../../app/charts/LineChart';
import { useAppData } from '../../app/dataContext';
import { personSlot } from '../../app/people';
import { Segmented } from '../../app/Segmented';
import type { Unit } from '../../lib/commonSchemas';
import { addDays } from '../../lib/days';
import { formatDay, todayIn } from '../../lib/dates';
import { bodyweightTrend, liftHistory, relativeStrength } from '../../lib/insights';
import { amrapIds } from '../../lib/progress';
import { LIFTS, type Exercise } from '../../lib/schemas';
import { weightSeries } from '../../lib/weightSeries';

type Range = '4w' | '12w' | '6m' | '1y' | 'all';
const RANGES = [
  ['4w', '4 weeks'],
  ['12w', '12 weeks'],
  ['6m', '6 months'],
  ['1y', '1 year'],
  ['all', 'All'],
] as const;
const RANGE_DAYS: Record<Exclude<Range, 'all'>, number> = {
  '4w': 27,
  '12w': 83,
  '6m': 182,
  '1y': 364,
};

export function WeightView() {
  const { athletes, selected } = useAthlete();
  const { days, sessions, exercises, blocks } = useAppData();
  const today = todayIn(new Date());
  const [hidden, setHidden] = useState<string[]>([]);
  const [range, setRange] = useState<Range>('12w');
  const [smoothing, setSmoothing] = useState<'daily' | 'avg7'>('avg7');
  const [unit, setUnit] = useState<Unit>(selected?.data.unit ?? 'lb');
  const [mode, setMode] = useState<'absolute' | 'percent'>('absolute');
  const from = range === 'all' ? null : addDays(today, -RANGE_DAYS[range]);

  const lines = useMemo(
    () =>
      athletes.map((a, i) => ({
        athlete: a,
        slot: personSlot(a.data.order, i),
        points: weightSeries(
          days.filter((d) => d.data.athleteId === a.id).map((d) => d.data),
          { from, to: today, unit, smoothing, mode },
        ),
      })),
    [athletes, days, from, today, unit, smoothing, mode],
  );
  const shown = lines.filter((l) => !hidden.includes(l.athlete.id));
  const dates = [...new Set(shown.flatMap((l) => l.points.map((p) => p.date)))].sort();
  const series = shown.map((l) => {
    const byDate = new Map(l.points.map((p) => [p.date, p.value]));
    return {
      id: l.athlete.id,
      label: l.athlete.data.name,
      slot: l.slot,
      values: dates.map((d) => byDate.get(d) ?? null),
    };
  });
  const format = (v: number) =>
    mode === 'percent'
      ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
      : v.toFixed(1);

  return (
    <div className="flex flex-col gap-6">
      <div role="group" aria-label="People shown" className="flex flex-wrap gap-1">
        {lines.map((l) => {
          const on = !hidden.includes(l.athlete.id);
          return (
            <button
              key={l.athlete.id}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setHidden(
                  on ? [...hidden, l.athlete.id] : hidden.filter((h) => h !== l.athlete.id),
                );
              }}
              className={`flex min-h-11 items-center gap-2 rounded-md border px-3 ${
                on ? 'border-iron font-semibold' : 'border-hairline text-iron-2'
              }`}
            >
              <span
                aria-hidden="true"
                className="h-0.5 w-4 rounded"
                style={{ background: on ? `var(--series-${String(l.slot)})` : 'var(--hairline)' }}
              />
              {l.athlete.data.name}
            </button>
          );
        })}
      </div>
      <Segmented label="Range" options={RANGES} value={range} onChange={setRange} />
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <Segmented
          label="Points"
          options={[
            ['avg7', '7-day average'],
            ['daily', 'Each day'],
          ]}
          value={smoothing}
          onChange={setSmoothing}
        />
        <Segmented
          label="Show"
          options={[
            ['absolute', 'Weight'],
            ['percent', '% change'],
          ]}
          value={mode}
          onChange={setMode}
        />
        {mode === 'absolute' && (
          <Segmented
            label="Unit"
            options={[
              ['lb', 'lb'],
              ['kg', 'kg'],
            ]}
            value={unit}
            onChange={setUnit}
          />
        )}
      </div>
      <LineChart
        title={
          mode === 'percent'
            ? 'Bodyweight, % change since the start of the range'
            : `Bodyweight (${unit})`
        }
        dates={dates}
        series={series}
        format={format}
        empty={
          shown.length === 0 ? 'Choose someone to show.' : 'No bodyweight logged in this range.'
        }
      />
      <p className="text-small text-iron-2">
        The 7-day average uses the days with a weight in the week up to each point. % change starts
        from each person’s first point in the range.
      </p>
      {selected && (
        <TrendAndStrength
          athleteId={selected.id}
          name={selected.data.name}
          unit={unit}
          days={days.filter((d) => d.data.athleteId === selected.id).map((d) => d.data)}
          sessions={sessions.filter((s) => s.data.athleteId === selected.id).map((s) => s.data)}
          exercises={exercises}
          blocks={blocks}
        />
      )}
    </div>
  );
}

const LIFT_LABEL = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' } as const;
/** "Oct 16, 2025": tests span years, so the year is always shown. */
const withYear = (date: string) =>
  new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));

/** The selected person's trend, and each tested single against their bodyweight that day. */
function TrendAndStrength({
  name,
  unit,
  days,
  sessions,
  exercises,
  blocks,
}: {
  athleteId: string;
  name: string;
  unit: Unit;
  days: Parameters<typeof bodyweightTrend>[0];
  sessions: Parameters<typeof liftHistory>[0];
  exercises: readonly { id: string; data: Exercise }[];
  blocks: Parameters<typeof amrapIds>[0];
}) {
  const trend = useMemo(() => bodyweightTrend(days, unit), [days, unit]);
  const rows = useMemo(() => {
    const ex = new Map(exercises.map((e) => [e.id, e.data]));
    const amrap = amrapIds(blocks);
    return LIFTS.flatMap((lift) =>
      relativeStrength(liftHistory(sessions, ex, lift, unit, amrap).tests, trend.points).map(
        (r) => ({ ...r, lift }),
      ),
    ).sort((a, b) => b.date.localeCompare(a.date) || a.lift.localeCompare(b.lift));
  }, [sessions, exercises, blocks, unit, trend.points]);
  const latest = trend.avg7[trend.avg7.length - 1];
  return (
    <section aria-labelledby="trend-h" className="flex flex-col gap-3">
      <h2 id="trend-h" className="font-semibold">
        {name}: trend and strength for bodyweight
      </h2>
      {latest ? (
        <p>
          <span className="scoreboard text-title font-semibold">
            {latest.value.toFixed(1)} {unit}
          </span>{' '}
          <span className="text-iron-2">
            7-day average on {formatDay(latest.date)}
            {trend.ratePerWeek !== null
              ? `, ${trend.ratePerWeek > 0 ? 'up' : trend.ratePerWeek < 0 ? 'down' : 'flat at'} ${Math.abs(trend.ratePerWeek).toFixed(1)} ${unit} a week over the last 3 weeks`
              : ''}
          </span>
        </p>
      ) : (
        <p className="text-iron-2">No bodyweight logged yet.</p>
      )}
      {rows.length === 0 ? (
        <p className="text-small text-iron-2">
          Tested singles show here with your bodyweight once a test day has a weight within 3 days.
        </p>
      ) : (
        <table className="w-full text-small tabular-nums">
          <caption className="sr-only">Tested singles against bodyweight that day</caption>
          <thead>
            <tr className="text-iron-2">
              <th scope="col" className="py-1 text-left font-normal">
                Test
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Lifted
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Bodyweight
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                × bodyweight
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.date}${r.lift}`} className="border-t border-hairline">
                <th scope="row" className="py-1.5 text-left font-normal">
                  {LIFT_LABEL[r.lift]}, {withYear(r.date)}
                  {r.kind === 'meet' ? ' (meet)' : ''}
                </th>
                <td className="py-1.5 text-right">{r.value}</td>
                <td className="py-1.5 text-right">{r.bodyweight}</td>
                <td className="py-1.5 text-right font-semibold">{r.ratio.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
