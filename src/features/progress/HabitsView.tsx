/**
 * Progress → Habits: a month calendar for the selected person and a week table of everyone.
 * Pick one habit to see ✓ hit, ✗ missed or blank (not logged, or no target), or All to see how
 * many of the day's judged habits were hit.
 */
import { useMemo, useState } from 'react';
import { useAthlete } from '../../app/athleteContext';
import { useAppData } from '../../app/dataContext';
import { Button } from '../../app/ui';
import { HABIT_LABEL, scorer, type DayScore } from '../../lib/board';
import { addDays, weekStart } from '../../lib/days';
import { addMonths, daysInMonth, formatDay, todayIn } from '../../lib/dates';
import type { HabitKey } from '../../lib/points';

type Pick = HabitKey | 'all';
const HABITS = Object.keys(HABIT_LABEL) as HabitKey[];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const monthTitle = (month: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-15T12:00:00Z`),
  );

/** What one cell shows, and how a screen reader says it. */
function cell(score: DayScore | null, pick: Pick): { text: string; label: string; tone: string } {
  if (!score) return { text: '', label: 'not yet', tone: '' };
  if (pick === 'all') {
    const judged = HABITS.filter((h) => score.statuses[h] !== 'blank');
    const hit = judged.filter((h) => score.statuses[h] === 'hit').length;
    return judged.length === 0
      ? { text: '', label: 'nothing to judge', tone: '' }
      : {
          text: `${String(hit)}/${String(judged.length)}`,
          label: `${String(hit)} of ${String(judged.length)} hit`,
          tone: 'font-semibold',
        };
  }
  const s = score.statuses[pick];
  return s === 'hit'
    ? { text: '✓', label: 'hit', tone: 'font-semibold text-plate-green' }
    : s === 'missed'
      ? { text: '✗', label: 'missed', tone: 'font-semibold text-plate-red' }
      : { text: '', label: 'not logged', tone: '' };
}

export function HabitsView() {
  const { athletes, selected } = useAthlete();
  const data = useAppData();
  const today = todayIn(new Date());
  const [pick, setPick] = useState<Pick>('all');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [week, setWeek] = useState(weekStart(today));
  const s = useMemo(() => scorer({ ...data, today }), [data, today]);
  const score = (athleteId: string, date: string) => (date > today ? null : s.day(athleteId, date));

  if (!selected) return <p className="text-iron-2">Add an athlete in More to see habits.</p>;

  const firstDay = `${month}-01`;
  const lead = (new Date(`${firstDay}T12:00:00Z`).getUTCDay() + 6) % 7;
  const monthDates = Array.from({ length: daysInMonth(month) }, (_, i) => addDays(firstDay, i));
  const weekDates = Array.from({ length: 7 }, (_, i) => addDays(week, i));

  return (
    <div className="flex flex-col gap-8">
      <div>
        <label htmlFor="habit-pick" className="font-semibold">
          Habit
        </label>
        <select
          id="habit-pick"
          className="mt-1 block min-h-11 w-full rounded-md border border-iron-2 bg-surface px-3 text-body text-iron"
          value={pick}
          onChange={(e) => {
            const v = e.target.value;
            setPick(v === 'all' ? 'all' : (HABITS.find((h) => h === v) ?? 'all'));
          }}
        >
          <option value="all">All habits (hit / judged)</option>
          {HABITS.map((h) => (
            <option key={h} value={h}>
              {HABIT_LABEL[h]}
            </option>
          ))}
        </select>
        <p className="mt-1 text-small text-iron-2">
          Blank means not logged or no target set. A planned session counts if it was done within a
          day of its date.
        </p>
      </div>

      <section aria-labelledby="month-h" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="month-h" className="font-semibold">
            {selected.data.name}, {monthTitle(month)}
          </h2>
          <div className="flex gap-1">
            <Button
              kind="quiet"
              aria-label="Previous month"
              onClick={() => {
                setMonth(addMonths(month, -1));
              }}
            >
              ‹
            </Button>
            <Button
              kind="quiet"
              aria-label="Next month"
              disabled={month >= today.slice(0, 7)}
              onClick={() => {
                setMonth(addMonths(month, 1));
              }}
            >
              ›
            </Button>
          </div>
        </div>
        <table className="w-full table-fixed text-center tabular-nums">
          <caption className="sr-only">
            {pick === 'all' ? 'All habits' : HABIT_LABEL[pick]} for {selected.data.name},{' '}
            {monthTitle(month)}
          </caption>
          <thead>
            <tr className="text-small text-iron-2">
              {WEEKDAYS.map((d) => (
                <th key={d} scope="col" className="py-1 font-normal">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: Math.ceil((lead + monthDates.length) / 7) }, (_, row) => (
              <tr key={row}>
                {Array.from({ length: 7 }, (_, col) => {
                  const date = monthDates[row * 7 + col - lead];
                  if (!date) return <td key={col} />;
                  const c = cell(score(selected.id, date), pick);
                  return (
                    <td key={col} className="p-0.5">
                      <div
                        className={`flex h-12 flex-col items-center justify-center rounded-md ${
                          date === today ? 'border-2 border-iron' : 'bg-surface'
                        }`}
                      >
                        <span className="text-small text-iron-2">{Number(date.slice(8))}</span>
                        <span aria-hidden="true" className={c.tone}>
                          {c.text}
                        </span>
                        <span className="sr-only">
                          {formatDay(date)}: {c.label}
                        </span>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="week-h" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="week-h" className="font-semibold">
            Everyone, week of {formatDay(week)}
          </h2>
          <div className="flex gap-1">
            <Button
              kind="quiet"
              aria-label="Previous week"
              onClick={() => {
                setWeek(addDays(week, -7));
              }}
            >
              ‹
            </Button>
            <Button
              kind="quiet"
              aria-label="Next week"
              disabled={week >= weekStart(today)}
              onClick={() => {
                setWeek(addDays(week, 7));
              }}
            >
              ›
            </Button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-center tabular-nums">
            <caption className="sr-only">Habits for everyone, week of {formatDay(week)}</caption>
            <thead>
              <tr className="text-small text-iron-2">
                <th scope="col" className="w-20 py-1 text-left font-normal">
                  <span className="sr-only">Person</span>
                </th>
                {weekDates.map((d, i) => (
                  <th key={d} scope="col" className="py-1 font-normal">
                    {WEEKDAYS[i]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {athletes.map((a) => (
                <tr key={a.id} className="border-t border-hairline">
                  <th scope="row" className="truncate py-2 text-left font-normal">
                    {a.data.name}
                  </th>
                  {weekDates.map((d) => {
                    const c = cell(score(a.id, d), pick);
                    return (
                      <td key={d} className="py-2">
                        <span aria-hidden="true" className={c.tone}>
                          {c.text}
                        </span>
                        <span className="sr-only">{c.label}</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
