/**
 * The read-first views of a block: Days (weeks across, days down) and Lifts (each main lift and
 * variation across the weeks, then each day's accessories). Editing lives in the Edit view.
 */
import { Link } from 'react-router';
import type { AccessoryRow, CellStatus, DayCell, LiftRow } from '../../lib/planViews';
import { formatDay } from '../../lib/dates';

const STATUS_TEXT: Record<CellStatus, string> = {
  done: 'logged',
  skipped: 'skipped',
  missed: 'missed',
  next: 'next up',
  planned: 'planned',
};
const DOT: Record<CellStatus, string> = {
  done: 'bg-plate-green',
  skipped: 'bg-iron-2',
  missed: 'bg-plate-red',
  next: 'border border-iron-2',
  planned: 'border border-iron-2',
};
const shortDay = (date: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );

export function DaysGrid({
  weeks,
  dayNumbers,
  cells,
  blockId,
  onOpen,
}: {
  weeks: number[];
  dayNumbers: number[];
  cells: Map<string, DayCell>;
  blockId: string;
  /** Called when a day is opened, before the link is followed. */
  onOpen?: () => void;
}) {
  return (
    <section aria-label="Days" className="flex flex-col gap-3">
      <div className="-mx-4 overflow-x-auto px-4">
        <table className="w-full border-separate border-spacing-1 text-small">
          <caption className="sr-only">Planned days by week, with what was logged</caption>
          <thead>
            <tr>
              <th scope="col" className="sr-only">
                Day
              </th>
              {weeks.map((w) => (
                <th key={w} scope="col" className="min-w-28 font-normal text-iron-2">
                  Week {w}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dayNumbers.map((n) => (
              <tr key={n}>
                <th scope="row" className="w-8 align-middle font-normal text-iron-2">
                  <span className="block -rotate-90 whitespace-nowrap">Day {n}</span>
                </th>
                {weeks.map((w) => {
                  const c = cells.get(`${String(w)}-${String(n)}`);
                  if (!c) return <td key={w} className="rounded-md bg-chalk" />;
                  const to = c.date
                    ? `/today?day=${c.date}`
                    : c.sessionId
                      ? `/log?session=${c.sessionId}`
                      : `/log?block=${blockId}&week=${String(w)}&day=${String(n)}`;
                  return (
                    <td key={w} className="h-full align-top">
                      <Link
                        to={to}
                        onClick={onOpen}
                        aria-label={`Week ${String(w)} day ${String(n)}${c.date ? `, ${formatDay(c.date)}` : ''}, ${STATUS_TEXT[c.status]}${c.exercise ? `: ${c.exercise} ${c.lines.join(', ')}` : ''}`}
                        className={`flex h-full min-h-24 flex-col gap-1 rounded-md bg-surface p-2 ${c.status === 'next' ? 'outline-2 -outline-offset-2 outline-iron' : ''}`}
                      >
                        <span className="flex items-center justify-between text-iron-2">
                          {c.date ? shortDay(c.date) : `Day ${String(n)}`}
                          <span className={`size-2 rounded-full ${DOT[c.status]}`} />
                        </span>
                        {c.exercise && (
                          <span className="font-semibold text-iron">{c.exercise}</span>
                        )}
                        {c.lines.map((l, i) => (
                          <span key={i} className="scoreboard leading-tight text-iron">
                            {l}
                          </span>
                        ))}
                        {c.more > 0 && <span className="text-iron-2">+{c.more} more</span>}
                      </Link>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex flex-wrap gap-4 text-small text-iron-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-plate-green" />
          Logged
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full border border-iron-2" />
          Planned (outlined: next up)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-plate-red" />
          Missed
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-iron-2" />
          Skipped
        </span>
      </p>
    </section>
  );
}

function LiftTable({ title, rows, weeks }: { title: string; rows: LiftRow[]; weeks: number[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <table className="w-full border-separate border-spacing-y-1 text-small">
        <caption className="mb-1 text-left font-semibold text-iron">{title}</caption>
        <thead>
          <tr className="text-iron-2">
            <th scope="col" className="pr-2 text-left font-normal">
              Lift
            </th>
            {weeks.map((w) => (
              <th key={w} scope="col" className="min-w-16 px-1 text-right font-normal">
                W{w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th
                scope="row"
                className="rounded-l-md bg-surface py-2 pr-2 pl-2 text-left font-semibold"
              >
                {r.label}
              </th>
              {weeks.map((w, i) => {
                const c = r.cells.find((x) => x.week === w);
                const last = i === weeks.length - 1;
                return (
                  <td
                    key={w}
                    className={`bg-surface px-1 py-2 text-right align-top ${last ? 'rounded-r-md' : ''}`}
                  >
                    {c ? (
                      <>
                        <span
                          className={`scoreboard block text-lead leading-none ${c.planned ? 'text-iron-2' : 'font-semibold'}`}
                        >
                          {c.load ?? '–'}
                        </span>
                        {c.change && (
                          <span
                            className={`block ${c.change.startsWith('+') ? 'text-plate-green' : 'text-iron-2'}`}
                          >
                            {c.change}
                          </span>
                        )}
                        <span className="block whitespace-nowrap text-iron-2">
                          {c.detail}
                          {c.planned && <span className="sr-only"> (planned)</span>}
                        </span>
                      </>
                    ) : (
                      <span className="text-iron-2">–</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LiftsGrid({
  rows,
  accessories,
  weeks,
}: {
  rows: LiftRow[];
  accessories: AccessoryRow[];
  weeks: number[];
}) {
  const dayNumbers = [...new Set(accessories.map((r) => r.day))];
  return (
    <section aria-label="Lifts" className="flex flex-col gap-4">
      <p className="text-small text-iron-2">
        Bold is what was lifted, grey is planned. The line under each load is the change from the
        week before, or the sets and reps. Accessories show each logged set on its own line.
      </p>
      <LiftTable title="Top singles" rows={rows.filter((r) => r.group === 'top')} weeks={weeks} />
      <LiftTable
        title="Back-offs and variations"
        rows={rows.filter((r) => r.group === 'work')}
        weeks={weeks}
      />
      {rows.length === 0 && (
        <p className="text-iron-2">No squat, bench or deadlift work planned in this block.</p>
      )}
      {dayNumbers.map((day) => (
        <AccessoryTable
          key={day}
          day={day}
          rows={accessories.filter((r) => r.day === day)}
          weeks={weeks}
        />
      ))}
    </section>
  );
}

/** One day's accessories across the weeks: every logged set on its own line, else the plan. */
function AccessoryTable({
  day,
  rows,
  weeks,
}: {
  day: number;
  rows: AccessoryRow[];
  weeks: number[];
}) {
  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <table className="w-full border-separate border-spacing-y-1 text-small">
        <caption className="mb-1 text-left font-semibold text-iron">Day {day} accessories</caption>
        <thead>
          <tr className="text-iron-2">
            <th scope="col" className="pr-2 text-left font-normal">
              Exercise
            </th>
            {weeks.map((w) => (
              <th key={w} scope="col" className="min-w-20 px-1 text-right font-normal">
                W{w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th
                scope="row"
                className="min-w-28 rounded-l-md bg-surface py-2 pr-2 pl-2 text-left align-top font-semibold"
              >
                {r.label}
              </th>
              {weeks.map((w, i) => {
                const c = r.cells.find((x) => x.week === w);
                const last = i === weeks.length - 1;
                return (
                  <td
                    key={w}
                    className={`bg-surface px-1 py-2 text-right align-top ${last ? 'rounded-r-md' : ''}`}
                  >
                    {c ? (
                      <>
                        {c.swappedFor && (
                          <span className="block text-iron-2">{c.swappedFor} instead</span>
                        )}
                        {c.added && <span className="block text-iron-2">added</span>}
                        {c.lines.map((line, j) => (
                          <span
                            key={j}
                            className={`block whitespace-nowrap tabular-nums ${c.planned ? 'text-iron-2' : 'font-semibold'}`}
                          >
                            {line}
                          </span>
                        ))}
                        {c.missed ? (
                          <span className="block text-iron-2">not logged</span>
                        ) : (
                          c.planned && <span className="sr-only"> (planned)</span>
                        )}
                      </>
                    ) : (
                      <span className="text-iron-2">–</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
