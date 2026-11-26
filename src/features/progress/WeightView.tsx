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
import { todayIn } from '../../lib/dates';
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
  const { days } = useAppData();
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
    </div>
  );
}
