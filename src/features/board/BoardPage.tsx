/**
 * Board: everyone ranked for logging their data or for healthy habits, over this week, month,
 * year or all time (weeks Monday–Sunday, New York time). Ties share a rank. Each row opens to
 * show where the points came from. Weight change never scores.
 */
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useAthlete } from '../../app/athleteContext';
import { useAppData } from '../../app/dataContext';
import { personSlot } from '../../app/people';
import { Segmented } from '../../app/Segmented';
import { Page } from '../../app/ui';
import { scorer, standings, type BoardKind } from '../../lib/board';
import { todayIn } from '../../lib/dates';
import { LOGGING_DAILY_CAP, periodStart, POINTS_WINDOW_DAYS, type Period } from '../../lib/points';

const KINDS = [
  ['logging', 'Logging'],
  ['healthy', 'Healthy habits'],
] as const;
const PERIODS = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
  ['all', 'All time'],
] as const;

const RULES: Record<BoardKind, string> = {
  logging: `+1 each for bodyweight, calories with all three macros, steps, incline walk and sleep; +2 for a session; +1 when every working set has an RPE or a rep time. At most ${String(LOGGING_DAILY_CAP)} a day.`,
  healthy:
    '+1 for each target met (calories, protein, carbs, fat, steps, incline walk, sleep) and +2 for a planned session done within a day of its date. Weight change never scores.',
};

export function BoardPage() {
  const [params, setParams] = useSearchParams();
  const kind: BoardKind = params.get('board') === 'healthy' ? 'healthy' : 'logging';
  const period: Period = PERIODS.find(([k]) => k === params.get('period'))?.[0] ?? 'week';
  const set = (next: { board?: BoardKind; period?: Period }) => {
    const board = next.board ?? kind;
    const p = next.period ?? period;
    setParams(
      { ...(board === 'logging' ? {} : { board }), ...(p === 'week' ? {} : { period: p }) },
      { replace: true },
    );
  };
  const { athletes } = useAthlete();
  const data = useAppData();
  const today = todayIn(new Date());
  const s = useMemo(() => scorer({ ...data, today }), [data, today]);
  const from = periodStart(period, today) ?? s.firstDate ?? today;
  const rows = useMemo(
    () =>
      standings(
        s,
        athletes.map((a) => a.id),
        kind,
        from,
        today,
      ),
    [s, athletes, kind, from, today],
  );
  const leader = Math.max(1, ...rows.map((r) => r.points));

  return (
    <Page title="Board">
      <div className="flex flex-col gap-3">
        <Segmented
          label="Board"
          options={KINDS}
          value={kind}
          onChange={(board) => {
            set({ board });
          }}
        />
        <Segmented
          label="Period"
          options={PERIODS}
          value={period}
          onChange={(p) => {
            set({ period: p });
          }}
        />
      </div>
      {athletes.length === 0 ? (
        <p className="text-iron-2">Add athletes in More to start the board.</p>
      ) : (
        <ol
          aria-label={`${kind === 'logging' ? 'Logging' : 'Healthy habits'} standings`}
          className="flex flex-col gap-2"
        >
          {rows.map((r) => {
            const index = athletes.findIndex((a) => a.id === r.athleteId);
            const name = athletes[index]?.data.name ?? 'Someone';
            const tied = rows.filter((x) => x.rank === r.rank).length > 1;
            return (
              <li key={r.athleteId} className="rounded-lg bg-surface px-4 py-3">
                <details>
                  <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3">
                    <span className="w-8 text-display font-bold tabular-nums">
                      {r.rank}
                      <span className="sr-only">{tied ? ' (tied)' : ''}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{name}</span>
                      <span
                        aria-hidden="true"
                        className="mt-1 block h-1.5 rounded-full bg-hairline"
                      >
                        <span
                          className="block h-1.5 rounded-full"
                          style={{
                            width: `${String((r.points / leader) * 100)}%`,
                            background: `var(--series-${String(personSlot(athletes[index]?.data.order, index))})`,
                          }}
                        />
                      </span>
                    </span>
                    <span className="text-lead font-semibold tabular-nums">
                      {r.points}
                      <span className="text-small font-normal text-iron-2"> pts</span>
                    </span>
                  </summary>
                  {r.breakdown.length === 0 ? (
                    <p className="mt-2 text-small text-iron-2">No points yet in this period.</p>
                  ) : (
                    <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-small">
                      {r.breakdown.map(([label, n]) => (
                        <div key={label} className="contents">
                          <dt className="text-iron-2">{label}</dt>
                          <dd className="text-right tabular-nums">
                            {n > 0 ? `+${String(n)}` : `−${String(-n)}`}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </details>
              </li>
            );
          })}
        </ol>
      )}
      <p className="text-small text-iron-2">
        {RULES[kind]} Entries count only if first made within {POINTS_WINDOW_DAYS} days of the day
        they’re for. All time covers the last five years. Tap a name to see where the points came
        from.
      </p>
    </Page>
  );
}
