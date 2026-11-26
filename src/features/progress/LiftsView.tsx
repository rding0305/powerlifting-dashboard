/**
 * Progress → Lifts for the selected athlete: e1RM per competition lift with tested singles,
 * working sets per week, sets per muscle this week against the four before, RPE and rep-time
 * drift at a repeated load, and block against block.
 */
import { useMemo, useState } from 'react';
import { useAthlete } from '../../app/athleteContext';
import { LineChart } from '../../app/charts/LineChart';
import { useAppData } from '../../app/dataContext';
import { Segmented } from '../../app/Segmented';
import { addDays, weekStart } from '../../lib/days';
import { formatDay, todayIn } from '../../lib/dates';
import { amrapIds, blockBests, liftDrift, liftWeeks, muscleWeek } from '../../lib/progress';
import { LIFTS, type Exercise, type Lift, type Muscle } from '../../lib/schemas';
import { REP_TIME_NOISE_S } from '../../lib/training';
import { fromKg } from '../../lib/units';

const LIFT_LABEL: Record<Lift, string> = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' };
const LIFT_SLOT: Record<Lift, 1 | 2 | 3> = { squat: 1, bench: 2, deadlift: 3 };
type Range = '12w' | '6m' | '1y' | 'all';
const RANGES = [
  ['12w', '12 weeks'],
  ['6m', '6 months'],
  ['1y', '1 year'],
  ['all', 'All'],
] as const;
const RANGE_DAYS: Record<Exclude<Range, 'all'>, number> = { '12w': 83, '6m': 182, '1y': 364 };

const muscleLabel = (m: Muscle) => m.replace('-', ' ').replace(/^./, (c) => c.toUpperCase());
const weekOf = (week: string) =>
  `Week of ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${week}T00:00:00Z`))}`;
const signed = (n: number, digits: number) =>
  `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(digits)}`;

export function LiftsView() {
  const { selected } = useAthlete();
  const data = useAppData();
  const [range, setRange] = useState<Range>('12w');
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
  const first = sessions.reduce<string | null>(
    (a, s) => (a === null || s.date < a ? s.date : a),
    null,
  );
  const from = range === 'all' ? (first ?? today) : addDays(today, -RANGE_DAYS[range]);
  const amrap = useMemo(() => amrapIds(data.blocks), [data.blocks]);
  const weeks = useMemo(
    () => liftWeeks(sessions, exercises, from, today, unit, amrap),
    [sessions, exercises, from, today, unit, amrap],
  );
  const thisWeek = weekStart(today);
  const muscles = useMemo(
    () => muscleWeek(sessions, exercises, thisWeek),
    [sessions, exercises, thisWeek],
  );
  const drift = useMemo(() => liftDrift(sessions, exercises, today), [sessions, exercises, today]);
  const blocks = useMemo(
    () =>
      blockBests(
        data.blocks.filter((b) => b.data.athleteId === selected?.id),
        sessions,
        exercises,
        unit,
        amrap,
      ).slice(0, 6),
    [data.blocks, selected?.id, sessions, exercises, unit, amrap],
  );

  if (!selected) return <p className="text-iron-2">Add an athlete in More to see progress.</p>;
  const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  const maxMuscle = Math.max(1, ...muscles.map((m) => Math.max(m.thisWeek, m.average ?? 0)));

  return (
    <div className="flex flex-col gap-10">
      <Segmented label="Range" options={RANGES} value={range} onChange={setRange} />

      <LineChart
        title={`Estimated max per week (${unit})`}
        dates={weeks.weeks}
        dateLabel={weekOf}
        format={(v) => num(v)}
        markerLabel="Tested single"
        series={LIFTS.map((lift) => ({
          id: lift,
          label: LIFT_LABEL[lift],
          slot: LIFT_SLOT[lift],
          values: weeks.e1rm[lift],
          markers: weeks.tested[lift],
        }))}
        empty="No sets with an RPE or a tested single in this range."
      />
      <p className="-mt-8 text-small text-iron-2">
        From the competition lifts only: a tested single, or a set with an RPE read on the chart.
        Sets without an RPE don’t make an estimate.
      </p>

      <LineChart
        title="Working sets per week (variations count toward their lift)"
        dates={weeks.weeks}
        dateLabel={weekOf}
        format={(v) => num(v)}
        series={LIFTS.map((lift) => ({
          id: lift,
          label: LIFT_LABEL[lift],
          slot: LIFT_SLOT[lift],
          values: weeks.sets[lift],
        }))}
      />

      <section aria-labelledby="muscles-h" className="flex flex-col gap-3">
        <h2 id="muscles-h" className="font-semibold">
          Sets per muscle this week
        </h2>
        <p className="text-small text-iron-2">
          Main muscles count a full set, helpers half. The tick is the average of the four weeks
          before.
        </p>
        {muscles.length === 0 ? (
          <p className="text-iron-2">No working sets logged this week yet.</p>
        ) : (
          <table className="w-full text-small tabular-nums">
            <caption className="sr-only">
              Working sets per muscle this week and the 4-week average
            </caption>
            <thead className="sr-only">
              <tr>
                <th scope="col">Muscle</th>
                <th scope="col">Sets this week</th>
                <th scope="col">4-week average</th>
              </tr>
            </thead>
            <tbody>
              {muscles.map((m) => (
                <tr key={m.muscle}>
                  <th scope="row" className="w-28 py-1 pr-2 text-left font-normal">
                    {muscleLabel(m.muscle)}
                  </th>
                  <td className="py-1">
                    <div className="relative h-4">
                      <div
                        className="h-4 rounded-r bg-series-1"
                        style={{ width: `${String((m.thisWeek / maxMuscle) * 100)}%` }}
                      />
                      {m.average !== null && (
                        <div
                          aria-hidden="true"
                          className="absolute -top-0.5 h-5 w-0.5 bg-iron"
                          style={{ left: `${String((m.average / maxMuscle) * 100)}%` }}
                        />
                      )}
                    </div>
                  </td>
                  <td className="w-24 py-1 pl-2 text-right">
                    <span className="font-semibold">{num(m.thisWeek)}</span>
                    <span className="text-iron-2">
                      {' '}
                      / {m.average === null ? '–' : num(m.average)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="drift-h" className="flex flex-col gap-3">
        <h2 id="drift-h" className="font-semibold">
          Same weight, last 8 weeks
        </h2>
        <p className="text-small text-iron-2">
          How hard the most repeated load felt, first week against latest. Rep-time changes under
          {` ${String(REP_TIME_NOISE_S)}`} s are noise.
        </p>
        <ul className="divide-y divide-hairline rounded-lg bg-surface">
          {LIFTS.map((lift) => {
            const d = drift[lift];
            return (
              <li key={lift} className="px-4 py-3">
                <p className="font-semibold">{LIFT_LABEL[lift]}</p>
                {d ? (
                  <p className="tabular-nums">
                    {num(Math.round(fromKg(d.loadKg, unit) * 4) / 4)} {unit} × {d.reps},{' '}
                    {d.points.length} weeks:{' '}
                    {d.rpeChange === null
                      ? 'RPE not logged both weeks'
                      : `RPE ${signed(d.rpeChange, 1)}`}
                    {', '}
                    {d.repTimeChange === null
                      ? 'rep time not logged both weeks'
                      : Math.abs(d.repTimeChange) < REP_TIME_NOISE_S
                        ? 'rep time about the same'
                        : `rep time ${signed(d.repTimeChange, 2)} s`}
                  </p>
                ) : (
                  <p className="text-iron-2">No load repeated in two weeks yet.</p>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="blocks-h" className="flex flex-col gap-3">
        <h2 id="blocks-h" className="font-semibold">
          Block against block ({unit})
        </h2>
        {blocks.length === 0 ? (
          <p className="text-iron-2">No sessions logged against a block yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-small tabular-nums">
              <caption className="sr-only">
                Best estimated max per lift in each block, newest first
              </caption>
              <thead>
                <tr className="text-iron-2">
                  <th scope="col" className="py-2 pr-2 text-left font-normal">
                    Block
                  </th>
                  {LIFTS.map((l) => (
                    <th key={l} scope="col" className="px-2 py-2 text-right font-normal">
                      {LIFT_LABEL[l]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {blocks.map((b, i) => {
                  const prev = blocks[i + 1];
                  return (
                    <tr key={b.blockId} className="border-t border-hairline">
                      <th scope="row" className="py-2 pr-2 text-left font-normal">
                        <span className="block font-semibold">{b.name}</span>
                        <span className="text-iron-2">{formatDay(b.startDate)}</span>
                      </th>
                      {LIFTS.map((l) => {
                        const v = b.best[l];
                        const p = prev?.best[l];
                        return (
                          <td key={l} className="px-2 py-2 text-right align-top">
                            {v ? (
                              <>
                                <span className="font-semibold">{num(v.value)}</span>
                                {v.source === 'tested' && (
                                  <span className="text-iron-2"> tested</span>
                                )}
                                {p && (
                                  <span className="block text-iron-2">
                                    {signed(Math.round((v.value - p.value) * 10) / 10, 1)}
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-iron-2">–</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
