/**
 * Progress → Training: how the work was spread and recorded. Sets per muscle by week (a heat map),
 * what got logged each week (RPE, rep times), and one card per block.
 */
import { useMemo } from 'react';
import { useAthlete } from '../../app/athleteContext';
import { useAppData } from '../../app/dataContext';
import { formatDay, todayIn } from '../../lib/dates';
import { addDays } from '../../lib/days';
import { blockCards, coverage, weeklyMuscles } from '../../lib/insights';
import { amrapIds } from '../../lib/progress';
import { LIFTS, type Exercise, type Muscle } from '../../lib/schemas';

const LIFT_LABEL = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' } as const;
const muscleLabel = (m: Muscle) => m.replace('-', ' ').replace(/^./, (c) => c.toUpperCase());
const shortWeek = (week: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'numeric', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${week}T00:00:00Z`),
  );
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${num(Math.abs(n))}`;

export function TrainingView() {
  const { selected } = useAthlete();
  const data = useAppData();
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
  const muscles = useMemo(
    () => weeklyMuscles(sessions, exercises, addDays(today, -7 * 11), today),
    [sessions, exercises, today],
  );
  const logged = useMemo(
    () => coverage(sessions, exercises, addDays(today, -7 * 25), today),
    [sessions, exercises, today],
  );
  const cards = useMemo(
    () =>
      blockCards(
        data.blocks.filter((b) => b.data.athleteId === selected?.id),
        sessions,
        exercises,
        unit,
        amrap,
        today,
      ),
    [data.blocks, selected?.id, sessions, exercises, unit, amrap, today],
  );
  if (!selected) return <p className="text-iron-2">Add an athlete in More to see progress.</p>;
  const peak = Math.max(1, ...muscles.rows.flatMap((r) => r.values));
  const share = (n: number, of: number) => (of === 0 ? null : n / of);

  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby="heat-h" className="flex flex-col gap-2">
        <h2 id="heat-h" className="font-semibold">
          Sets per muscle, last 12 weeks
        </h2>
        <p className="text-small text-iron-2">
          Main muscles count a full set, helpers half. Darker is more.
        </p>
        <div className="-mx-4 overflow-x-auto px-4">
          <table className="text-small tabular-nums">
            <caption className="sr-only">
              Working sets per muscle in each of the last 12 weeks
            </caption>
            <thead>
              <tr>
                <th scope="col" className="pr-2 text-left font-normal text-iron-2">
                  Muscle
                </th>
                {muscles.weeks.map((w) => (
                  <th
                    key={w}
                    scope="col"
                    className="w-7 px-0.5 text-center font-normal text-iron-2"
                  >
                    <span className="sr-only">Week of </span>
                    {shortWeek(w)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {muscles.rows.map((r) => (
                <tr key={r.muscle}>
                  <th scope="row" className="py-0.5 pr-2 text-left font-normal whitespace-nowrap">
                    {muscleLabel(r.muscle)}
                  </th>
                  {r.values.map((v, i) => (
                    <td key={muscles.weeks[i]} className="p-0.5">
                      <span
                        title={`${num(v)} sets`}
                        className="flex h-7 w-7 items-center justify-center rounded text-[0.7rem]"
                        style={{
                          background:
                            v > 0
                              ? `color-mix(in srgb, var(--series-1) ${String(Math.round(12 + (v / peak) * 48))}%, var(--surface))`
                              : 'var(--surface)',
                          color: 'var(--iron)',
                        }}
                      >
                        {v > 0 ? num(v) : ''}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {muscles.rows.length === 0 && <p className="text-iron-2">No sets logged in these weeks.</p>}
      </section>

      <section aria-labelledby="cov-h" className="flex flex-col gap-2">
        <h2 id="cov-h" className="font-semibold">
          What got logged, last 26 weeks
        </h2>
        <p className="text-small text-iron-2">
          The share of each week’s sets with the number written down. Estimates need RPE on the main
          lifts; speed needs rep times.
        </p>
        <div className="-mx-4 overflow-x-auto px-4">
          <table className="text-small">
            <caption className="sr-only">
              Share of sets logged with RPE and rep time per week
            </caption>
            <thead className="sr-only">
              <tr>
                <th scope="col">What</th>
                {logged.map((w) => (
                  <th key={w.week} scope="col">
                    Week of {shortWeek(w.week)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['RPE, main lifts', (w) => share(w.mainRpe, w.main)],
                  ['Rep time, main lifts', (w) => share(w.mainTime, w.main)],
                  ['RPE, isolation', (w) => share(w.isoRpe, w.iso)],
                ] as const satisfies readonly (readonly [
                  string,
                  (w: (typeof logged)[number]) => number | null,
                ])[]
              ).map(([label, f]) => (
                <tr key={label}>
                  <th scope="row" className="pr-2 text-left font-normal whitespace-nowrap">
                    {label}
                  </th>
                  {logged.map((w) => {
                    const v = f(w);
                    return (
                      <td key={w.week} className="p-px">
                        <span
                          title={v === null ? 'No sets' : `${String(Math.round(v * 100))}%`}
                          className="block h-6 w-2.5 rounded-sm"
                          style={{
                            background:
                              v === null
                                ? 'transparent'
                                : `color-mix(in srgb, var(--series-1) ${String(Math.round(8 + v * 92))}%, var(--surface))`,
                          }}
                        >
                          <span className="sr-only">
                            {v === null ? 'no sets' : `${String(Math.round(v * 100))}%`}
                          </span>
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="blocks-h" className="flex flex-col gap-3">
        <h2 id="blocks-h" className="font-semibold">
          Blocks ({unit})
        </h2>
        {cards.length === 0 && (
          <p className="text-iron-2">No sessions logged against a block yet.</p>
        )}
        {cards.slice(0, 8).map((c) => (
          <article key={c.blockId} className="flex flex-col gap-3 rounded-lg bg-surface p-4">
            <header>
              <h3 className="font-semibold">{c.name}</h3>
              <p className="text-small text-iron-2">
                {formatDay(c.startDate)} to {formatDay(c.endDate)}
              </p>
            </header>
            <dl className="grid grid-cols-3 gap-2">
              {LIFTS.map((l) => {
                const b = c.best[l];
                const ch = c.change[l];
                return (
                  <div key={l}>
                    <dt className="text-small text-iron-2">{LIFT_LABEL[l]}</dt>
                    <dd className="scoreboard text-lead font-semibold">
                      {b ? num(b.value) : '–'}
                      {b?.source === 'tested' && (
                        <span className="ml-1 text-small font-normal text-iron-2">tested</span>
                      )}
                    </dd>
                    {ch !== null && (
                      <dd className={`text-small ${ch > 0 ? 'text-plate-green' : 'text-iron-2'}`}>
                        {signed(ch)} on the block before
                      </dd>
                    )}
                  </div>
                );
              })}
            </dl>
            <p className="text-small text-iron-2">
              {num(c.mainSetsPerWeek)} main-lift sets a week
              {c.plannedDays > 0
                ? `, ${String(c.loggedDays)} of ${String(c.plannedDays)} planned days logged`
                : ''}
              {c.skippedDays > 0 ? `, ${String(c.skippedDays)} skipped` : ''}
            </p>
          </article>
        ))}
      </section>
    </div>
  );
}
