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
import { todayIn } from '../../lib/dates';
import { addDays, weekStart } from '../../lib/days';
import {
  estimateCheck,
  liftHistory,
  repeatSets,
  slowdowns,
  speedTrend,
  timedSets,
  type SpeedFit,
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
  const [refKey, setRefKey] = useState<string | null>(null);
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
  const timed = useMemo(
    () => timedSets(sessions, exercises, lift, unit),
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

  // Speed: singles of the last 8 weeks against earlier ones, in one kind of sleeves for squat
  // (the page's choice, else the sleeves of the latest timed single).
  const singles = timed.filter((p) => p.reps === 1 && p.date >= from);
  const sleeve: 'all' | 'none' | 'stiff' = !split
    ? 'all'
    : gear !== 'all'
      ? gear
      : singles.at(-1)?.stiff
        ? 'stiff'
        : 'none';
  const trend = speedTrend(
    singles.filter((p) => inGroup(sleeve, p.stiff)),
    today,
  );
  const lineOf = (f: SpeedFit | null) =>
    f
      ? {
          line: {
            x1: f.lo,
            y1: f.slope * f.lo + f.intercept,
            x2: f.hi,
            y2: f.slope * f.hi + f.intercept,
          },
        }
      : {};
  const asPoints = (list: typeof singles) =>
    list.map((p) => ({
      x: p.load,
      y: p.repTime,
      label: short(p.date),
      ...(p.max ? { hollow: true, note: 'Near max: left out of the comparison' } : {}),
    }));
  const scatter: ScatterGroup[] = [
    {
      id: 'recent',
      label: 'Last 8 weeks',
      slot: slotOf(sleeve),
      shape: 'circle',
      points: asPoints(trend.recent),
      ...lineOf(trend.recentFit),
    },
    {
      id: 'earlier',
      label: 'Earlier',
      slot: 'muted',
      shape: 'square',
      points: asPoints(trend.earlier),
      ...lineOf(trend.earlierFit),
    },
  ];
  const sleeveNote = !split
    ? ''
    : sleeve === 'stiff'
      ? ', in stiff sleeves'
      : ', without stiff sleeves';
  const secs = (v: number) => `${v.toFixed(2)} s`;
  const headline =
    trend.diff !== null && trend.at !== null && trend.recentAt !== null && trend.earlierAt !== null
      ? `${
          Math.abs(trend.diff) < REP_TIME_NOISE_S
            ? 'About the same speed as before'
            : `${Math.abs(trend.diff).toFixed(2)} s ${trend.diff < 0 ? 'faster' : 'slower'} than before`
        } at ${num(trend.at)} ${unit}: ${secs(trend.recentAt)} now, ${secs(trend.earlierAt)} earlier.`
      : trend.recent.length === 0
        ? `No timed singles in the last 8 weeks${sleeveNote}.`
        : trend.earlier.length === 0
          ? 'Nothing timed before the last 8 weeks in this range to compare with. Try a longer range.'
          : 'Your recent singles are at weights you didn’t time before, so there’s nothing like-for-like yet.';

  // The same weight × reps timed on different days, to follow over time.
  // For squat, a repeat must be in the same sleeves: count each shown sleeve group apart.
  const repeats = [
    ...new Map(
      groups
        .flatMap((g) => repeatSets(timed.filter((p) => inGroup(g, p.stiff))))
        .sort((a, b) => a.days - b.days)
        .map((r) => [`${String(r.load)}x${String(r.reps)}`, r] as const),
    ).values(),
  ].sort((a, b) => b.days - a.days || b.load - a.load || a.reps - b.reps);
  const keyOf = (r: { load: number; reps: number }) => `${String(r.load)}x${String(r.reps)}`;
  const chosen = repeats.find((r) => keyOf(r) === refKey) ?? repeats[0] ?? null;
  const atSet = chosen ? timed.filter((p) => p.load === chosen.load && p.reps === chosen.reps) : [];
  const atDates = [...new Set(atSet.map((p) => p.date))].sort();
  const atSeries: Series[] = groups
    .map((g) => ({
      id: g,
      label: labelOf(g),
      slot: slotOf(g),
      values: atDates.map((d) => {
        const p = atSet.filter((x) => x.date === d && inGroup(g, x.stiff));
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
                {b.kind === 'meet' ? 'at the meet' : 'in the gym'} on {short(b.date)}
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
                  <span className="font-semibold">{short(c.date)}</span>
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
        <h2 id="speed-h" className="font-semibold">
          Faster at the same weight?
        </h2>
        <p className="text-lead">{headline}</p>
        <ScatterChart
          title={`Singles: the last 8 weeks against earlier${sleeveNote}`}
          groups={scatter}
          xLabel={`Load (${unit})`}
          yLabel="Rep time (s)"
          formatX={num}
          xUnit={unit}
          formatY={secs}
          empty="No timed singles in this range. Rep times go in Log, on each set."
        />
        <p className="text-small text-iron-2">
          Compared at a weight you lifted in both periods: the middle rep time there in each. Lines
          run through each period’s singles. Hollow marks are near-max grinds (RPE 9.5 or more, or
          meet attempts): shown, but left out of both, since rep time shoots up close to a max.
          Lower is faster. Speed is only compared with your own earlier reps on this lift; it never
          predicts a max.
        </p>
        {chosen ? (
          <div className="flex flex-col gap-2">
            <label className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">Speed at</span>
              <select
                className="min-h-11 rounded-md border border-iron-2 bg-surface px-3"
                value={keyOf(chosen)}
                onChange={(e) => {
                  setRefKey(e.target.value);
                }}
              >
                {repeats.map((r) => (
                  <option key={keyOf(r)} value={keyOf(r)}>
                    {num(r.load)} {unit} × {r.reps} ({r.days} days)
                  </option>
                ))}
              </select>
            </label>
            <LineChart
              title={`Rep time at ${num(chosen.load)} ${unit} × ${String(chosen.reps)}, every day it was timed (s)`}
              dates={atDates}
              format={(v) => String(Number(v.toFixed(3)))}
              series={atSeries}
            />
            <p className="text-small text-iron-2">
              Any weight and reps timed on two or more days. On a day with several sets, the fastest
              one.
            </p>
          </div>
        ) : (
          <p className="text-iron-2">
            No weight and reps timed on two different days yet. Time a repeat in Log to follow it
            here.
          </p>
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
                      {short(d.date)}, {num(d.load)} × {d.reps}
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
