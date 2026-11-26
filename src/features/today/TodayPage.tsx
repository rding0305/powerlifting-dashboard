/**
 * Today: the selected athlete's planned day (or the next one), each exercise with what they did
 * last time, a button into the log, and the daily log.
 */
import { Link } from 'react-router';
import { useAthlete } from '../../app/athleteContext';
import { useAppData } from '../../app/dataContext';
import { Page } from '../../app/ui';
import { formatDay, todayIn } from '../../lib/dates';
import { backupAge, daysAgo } from '../../lib/status';
import type { Exercise } from '../../lib/schemas';
import {
  lastTime,
  loggedFor,
  nextPlanned,
  plannedOn,
  prescriptionText,
  setsText,
  type PlannedRef,
} from '../../lib/today';
import { DailyLogCard } from './DailyLogCard';

const primaryLink =
  'inline-flex min-h-11 items-center rounded-md bg-iron px-4 font-semibold text-on-iron';
const quietLink = 'inline-flex min-h-11 items-center px-2 font-semibold text-plate-blue';

export function TodayPage() {
  const { selected } = useAthlete();
  const data = useAppData();
  const today = todayIn(new Date());
  if (!selected) {
    return (
      <Page title="Today">
        <p className="text-iron-2">
          Add an athlete in{' '}
          <Link to="/more" className="font-semibold text-plate-blue underline underline-offset-4">
            More
          </Link>{' '}
          to start.
        </p>
      </Page>
    );
  }
  const unit = selected.data.unit;
  const exercises = new Map(data.exercises.map((e) => [e.id, e.data] as [string, Exercise]));
  const ref = plannedOn(data.blocks, selected.id, today);
  const next = ref ? null : nextPlanned(data.blocks, selected.id, today);
  const logged = ref ? loggedFor(data.sessions, ref) : null;
  const unplannedToday = data.sessions.filter(
    (s) => s.data.athleteId === selected.id && s.data.date === today && !s.data.planned,
  );

  return (
    <Page title="Today">
      <p className="-mt-4 text-iron-2">{formatDay(today)}</p>
      <AppHealth />
      {ref ? (
        <PlannedDayCard
          refDay={ref}
          athleteId={selected.id}
          today={today}
          exercises={exercises}
          unit={unit}
          logged={logged?.id ?? null}
          sessions={data.sessions}
        />
      ) : (
        <section className="flex flex-col gap-3" aria-label="No session planned today">
          <p>No session planned today.</p>
          {next?.day.date && (
            <p className="text-iron-2">
              Next: {formatDay(next.day.date)}, {next.block.name} week {next.day.week} day{' '}
              {next.day.day}.
            </p>
          )}
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        {unplannedToday.map((s) => (
          <Link key={s.id} to={`/log?session=${s.id}`} className={quietLink}>
            Edit today’s extra session
          </Link>
        ))}
        <Link to={`/log?date=${today}`} className={quietLink}>
          Log an unplanned session
        </Link>
      </div>
      <DailyLogCard athleteId={selected.id} unit={unit} />
    </Page>
  );
}

/** A quiet line when the backup is old or the server had problems this week; nothing otherwise. */
function AppHealth() {
  const { status } = useAppData();
  const age = backupAge(status.lastBackupAt, new Date());
  const problems = status.problems.length;
  if (!age.due && problems === 0) return null;
  const link = 'font-semibold text-plate-blue underline underline-offset-4';
  return (
    <section aria-label="App health" className="flex flex-col gap-1 text-iron-2">
      {age.due && (
        <p>
          {age.days === null
            ? 'No backup downloaded yet. '
            : `Last backup was ${daysAgo(age.days)}. `}
          <Link to="/more" className={link}>
            Download one in More
          </Link>
          .
        </p>
      )}
      {problems > 0 && (
        <p>
          The server hit {problems === 1 ? 'a problem' : `${String(problems)} problems`} in the last
          7 days.{' '}
          <Link to="/more" className={link}>
            See More
          </Link>
          .
        </p>
      )}
    </section>
  );
}

function PlannedDayCard({
  refDay,
  athleteId,
  today,
  exercises,
  unit,
  logged,
  sessions,
}: {
  refDay: PlannedRef;
  athleteId: string;
  today: string;
  exercises: Map<string, Exercise>;
  unit: 'lb' | 'kg';
  logged: string | null;
  sessions: Parameters<typeof lastTime>[0];
}) {
  const { block, day } = refDay;
  return (
    <section aria-labelledby="planned-heading" className="flex flex-col gap-3">
      <div>
        <h2 id="planned-heading" className="text-lead font-semibold">
          {block.name}, week {day.week} day {day.day}
        </h2>
        {logged && <p className="text-plate-green">Logged.</p>}
      </div>
      <ol className="divide-y divide-hairline rounded-lg bg-surface">
        {day.items.map((p) => {
          const last = lastTime(sessions, athleteId, p.exerciseId, today);
          return (
            <li key={p.id} className="flex flex-col gap-0.5 px-4 py-3">
              <span className="font-semibold">
                {exercises.get(p.exerciseId)?.name ?? 'Unknown exercise'}
              </span>
              <span className="scoreboard text-lead">{prescriptionText(p, unit)}</span>
              {p.note && <span className="text-small text-iron-2">{p.note}</span>}
              <span className="text-small text-iron-2">
                {last ? `Last time: ${setsText(last.sets, unit)}` : 'No earlier sets'}
              </span>
            </li>
          );
        })}
        {day.items.length === 0 && (
          <li className="px-4 py-3 text-iron-2">Nothing planned on this day.</li>
        )}
      </ol>
      <div>
        <Link
          to={
            logged
              ? `/log?session=${logged}`
              : `/log?date=${today}&block=${refDay.blockId}&week=${String(day.week)}&day=${String(day.day)}`
          }
          className={primaryLink}
        >
          {logged ? 'Edit this session' : 'Start session'}
        </Link>
      </div>
    </section>
  );
}
