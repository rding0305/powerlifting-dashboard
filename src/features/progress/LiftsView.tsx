/**
 * Progress → Lifts: one lift at a time. Tested maxes anchor the chart with weekly estimates
 * behind them (squat split by stiff knee sleeves), how well estimates matched the next test,
 * speed against load and at one load over time, slowdown across back-offs, and weekly sets.
 */
import { useMemo, useState } from 'react';
import { useAthlete } from '../../app/athleteContext';
import { BarChart } from '../../app/charts/BarChart';
import { LineChart, type Series } from '../../app/charts/LineChart';
import { ScatterChart, type ScatterGroup } from '../../app/charts/ScatterChart';
import { useAppData } from '../../app/dataContext';
import { Segmented } from '../../app/Segmented';
import { formatDay, todayIn } from '../../lib/dates';
import { addDays, weekStart } from '../../lib/days';
import {
  estimateCheck,
  liftHistory,
  referenceLoads,
  slowdowns,
  speedPoints,
} from '../../lib/insights';
import { amrapIds, liftWeeks, weeksBetween } from '../../lib/progress';
import type { Exercise, Lift } from '../../lib/schemas';
import { REP_TIME_NOISE_S } from '../../lib/training';

const LIFTS = [
  ['squat', 'Squat'],
  ['bench', 'Bench'],
  ['deadlift', 'Deadlift'],
] as const;
const LIFT_SLOT: Record<Lift, 1 | 2 | 3> = { squat: 1, bench: 2, deadlift: 3 };
type Range = '12w' | '6m' | '1y' | 'all';
const RANGES = [
  ['12w', '12 weeks'],
  ['6m', '6 months'],
  ['1y', '1 year'],
  ['all', 'All'],
] as const;
const RANGE_DAYS: Record<Exclude<Range, 'all'>, number> = { '12w': 83, '6m': 182, '1y': 364 };
type Gear = 'all' | 'none' | 'stiff';
const GEARS = [
  ['all', 'All'],
  ['none', 'No stiff sleeves'],
  ['stiff', 'Stiff sleeves'],
] as const;
// Short enough for the chart's end labels on a phone.
const GEAR_LABEL = { none: 'No stiff', stiff: 'Stiff' } as const;

const short = (date: string) =>
  new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
const weekOf = (week: string) => `Week of ${short(week)}`;
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const signed = (n: number, digits: number) =>
  `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(digits)}`;

export function LiftsView() {
  const { selected } = useAthlete();
  const data = useAppData();
  const [lift, setLift] = useState<Lift>('squat');
  const [range, setRange] = useState<Range>('1y');
  const [gear, setGear] = useState<Gear>('all');
  const [refLoad, setRefLoad] = useState<number | null>(null);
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
  const amrap = useMemo(() => amrapIds(data.blocks), [data.blocks]);
  const first = sessions.reduce<string | null>(
    (a, s) => (a === null || s.date < a ? s.date : a),
    null,
  );
  const from = range === 'all' ? (first ?? today) : addDays(today, -RANGE_DAYS[range]);
  const history = useMemo(
    () => liftHistory(sessions, exercises, lift, unit, amrap),
    [sessions, exercises, lift, unit, amrap],
  );
  const speed = useMemo(
    () => speedPoints(sessions, exercises, lift, unit),
    [sessions, exercises, lift, unit],
  );
  const slow = useMemo(
    () => slowdowns(sessions, exercises, lift, unit),
    [sessions, exercises, lift, unit],
  );
  const sets = useMemo(
    () => liftWeeks(sessions, exercises, from, today, unit, amrap),
    [sessions, exercises, from, today, unit, amrap],
  );

  if (!selected) return <p className="text-iron-2">Add an athlete in More to see progress.</p>;

  const split = lift === 'squat';
  const groups: ('all' | 'none' | 'stiff')[] = !split
    ? ['all']
    : gear === 'all'
      ? ['none', 'stiff']
      : [gear];
  const inGroup = (g: 'all' | 'none' | 'stiff', stiff: boolean) =>
    g === 'all' || (g === 'stiff') === stiff;
  const slotOf = (g: 'all' | 'none' | 'stiff') => (g === 'stiff' ? 2 : LIFT_SLOT[lift]);
  const labelOf = (g: 'all' | 'none' | 'stiff') =>
    g === 'all' ? (LIFTS.find(([k]) => k === lift)?.[1] ?? lift) : GEAR_LABEL[g];

  // Tested maxes and estimates, by week.
  const weeks = weeksBetween(from, today);
  const series: Series[] = groups.map((g) => ({
    id: g,
    label: labelOf(g),
    slot: slotOf(g),
    // Best of the week: a week can hold sessions in and out of stiff sleeves.
    values: weeks.map((w) => {
      const e = history.estimates.filter((x) => x.week === w && inGroup(g, x.stiff));
      return e.length ? Math.max(...e.map((x) => x.value)) : null;
    }),
    markers: weeks.map((w) => {
      const t = history.tests.filter((x) => weekStart(x.date) === w && inGroup(g, x.stiff));
      return t.length ? Math.max(...t.map((x) => x.value)) : null;
    }),
  }));
  const best = (stiff?: boolean) =>
    history.tests
      .filter((t) => stiff === undefined || t.stiff === stiff)
      .reduce<(typeof history.tests)[number] | null>(
        (a, t) => (!a || t.value > a.value ? t : a),
        null,
      );
  const bestLines = split
    ? ([false, true] as const).flatMap((s) => {
        const b = best(s);
        return b ? [{ b, label: s ? 'in stiff sleeves' : 'without stiff sleeves' }] : [];
      })
    : (() => {
        const b = best();
        return b ? [{ b, label: '' }] : [];
      })();
  const checks = estimateCheck(history, split).reverse();

  // Speed.
  const inRange = speed.filter((p) => p.date >= from);
  const scatter: ScatterGroup[] = groups.map((g) => ({
    id: g,
    label: labelOf(g),
    slot: slotOf(g),
    shape: g === 'stiff' ? 'square' : 'circle',
    points: inRange
      .filter((p) => inGroup(g, p.stiff))
      .map((p) => ({ x: p.load, y: p.repTime, label: short(p.date) })),
  }));
  const loads = referenceLoads(speed);
  const load = refLoad !== null && loads.includes(refLoad) ? refLoad : (loads[0] ?? null);
  const atLoad = load === null ? [] : speed.filter((p) => p.load === load);
  const atDates = [...new Set(atLoad.map((p) => p.date))].sort();
  const atSeries: Series[] = groups
    .map((g) => ({
      id: g,
      label: labelOf(g),
      slot: slotOf(g),
      values: atDates.map((d) => {
        const p = atLoad.filter((x) => x.date === d && inGroup(g, x.stiff));
        return p.length ? Math.min(...p.map((x) => x.repTime)) : null;
      }),
    }))
    .filter((s) => s.values.some((v) => v !== null));

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-3">
        <Segmented label="Lift" options={LIFTS} value={lift} onChange={setLift} />
        <Segmented label="Range" options={RANGES} value={range} onChange={setRange} />
        {split && (
          <Segmented label="Knee sleeves" options={GEARS} value={gear} onChange={setGear} />
        )}
      </div>

      <section aria-label="Best tested" className="flex flex-col gap-1">
        {bestLines.length === 0 ? (
          <p className="text-iron-2">
            No tested single yet: a meet attempt, or a single at RPE 9.5 or more.
          </p>
        ) : (
          bestLines.map(({ b, label }) => (
            <p key={label}>
              <span className="scoreboard text-title font-semibold">
                {num(b.value)} {unit}
              </span>{' '}
              <span className="text-iron-2">
                best tested{label ? ` ${label}` : ''},{' '}
                {b.kind === 'meet' ? 'at the meet' : 'in the gym'} on {formatDay(b.date)}
              </span>
            </p>
          ))
        )}
      </section>

      <div className="flex flex-col gap-2">
        <LineChart
          title={`Tested maxes and estimates (${unit})`}
          dates={weeks}
          dateLabel={weekOf}
          format={num}
          markerLabel="Tested single"
          series={series}
          empty="No tested single or set with an RPE in this range."
        />
        <p className="text-small text-iron-2">
          Rings are tested singles. Lines are the week’s best estimate from a set with an RPE of 6
          or more, read on the RPE chart.
          {split && ' Squat in stiff sleeves is kept apart: it’s a different number.'}
        </p>
      </div>

      <section aria-labelledby="check-h" className="flex flex-col gap-2">
        <h2 id="check-h" className="font-semibold">
          Estimates against tests
        </h2>
        <p className="text-small text-iron-2">
          The last estimate in the 16 weeks before each test, against what you lifted
          {split ? ', in the same sleeves' : ''}. It shows how well your RPE calls have been
          reading.
        </p>
        {checks.length === 0 ? (
          <p className="text-iron-2">No test with an estimate before it yet.</p>
        ) : (
          <ul className="divide-y divide-hairline rounded-lg bg-surface">
            {checks.map((c) => (
              <li key={c.date} className="flex items-baseline justify-between gap-3 px-4 py-3">
                <span>
                  <span className="font-semibold">{formatDay(c.date)}</span>
                  <span className="block text-small text-iron-2">
                    Estimate {num(c.estimate)} (week of {short(c.estimateWeek)}), tested{' '}
                    {num(c.tested)}
                  </span>
                </span>
                <span className="scoreboard text-lead">{signed(c.diffPct, 1)}%</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="speed-h" className="flex flex-col gap-3">
        <h2 id="speed-h" className="sr-only">
          Speed
        </h2>
        <ScatterChart
          title="Singles: load against rep time"
          groups={scatter}
          xLabel={`Load (${unit})`}
          yLabel="Rep time (s)"
          formatX={(v) => num(v)}
          formatY={(v) => `${v.toFixed(2)} s`}
          empty="No timed singles in this range. Rep times go in Log, on each set."
        />
        <p className="text-small text-iron-2">
          Lower is faster. Speed is only compared with your own earlier reps on this lift; it never
          predicts a max.
        </p>
        {loads.length > 0 && load !== null && (
          <div className="flex flex-col gap-2">
            <label className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">Speed at</span>
              <select
                className="min-h-11 rounded-md border border-iron-2 bg-surface px-3"
                value={load}
                onChange={(e) => {
                  setRefLoad(Number(e.target.value));
                }}
              >
                {loads.map((l) => (
                  <option key={l} value={l}>
                    {num(l)} {unit}
                  </option>
                ))}
              </select>
            </label>
            <LineChart
              title={`Rep time at ${num(load)} ${unit}, every day it was timed (s)`}
              dates={atDates}
              format={(v) => v.toFixed(2)}
              series={atSeries}
            />
          </div>
        )}
      </section>

      <section aria-labelledby="slow-h" className="flex flex-col gap-2">
        <h2 id="slow-h" className="font-semibold">
          Slowdown across back-offs
        </h2>
        <p className="text-small text-iron-2">
          First timed set against the last at the same load and reps. Under {REP_TIME_NOISE_S} s is
          noise; above it, the sets after the slowdown were practising tired reps.
        </p>
        {slow.length === 0 ? (
          <p className="text-iron-2">No session with two timed back-offs at one load yet.</p>
        ) : (
          <ul className="divide-y divide-hairline rounded-lg bg-surface">
            {slow.slice(0, 8).map((d) => {
              const slower = d.diff >= REP_TIME_NOISE_S;
              return (
                <li
                  key={`${d.date}${String(d.load)}`}
                  className="flex items-baseline justify-between gap-3 px-4 py-3"
                >
                  <span>
                    <span className="font-semibold">
                      {formatDay(d.date)}, {num(d.load)} × {d.reps}
                    </span>
                    <span className="block text-small text-iron-2">
                      {d.first} s to {d.last} s
                    </span>
                  </span>
                  <span className={slower ? 'font-semibold text-plate-red' : 'text-iron-2'}>
                    {Math.abs(d.diff) < REP_TIME_NOISE_S
                      ? 'about the same'
                      : `${signed(d.diff, 2)} s${slower ? ' slower' : ' faster'}`}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <BarChart
        title="Working sets per week (variations included)"
        dates={sets.weeks}
        values={sets.sets[lift]}
        slot={LIFT_SLOT[lift]}
        dateLabel={weekOf}
        unit="sets"
      />
    </div>
  );
}
