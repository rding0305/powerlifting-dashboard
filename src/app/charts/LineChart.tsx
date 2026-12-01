/**
 * A small SVG line chart for Progress: one y-axis, up to three series in the series tokens, an
 * optional ring marker per point (tested singles), a crosshair that snaps to the nearest date
 * (pointer or arrow keys), direct end labels, a legend for two or more series, and a table view
 * with every value. Drawn at the container's real width so text never scales.
 *
 * The readout sits above the plot, never over it, so it can't hide a line or a ring. It shows
 * the latest point until a date is tapped; tapping anywhere off the chart goes back to the latest.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ticks, useWidth, xTickIndexes } from './useWidth';

export interface Series {
  id: string;
  label: string;
  /** 1, 2 or 3: the series token, fixed per person or lift so toggling never repaints. */
  slot: 1 | 2 | 3;
  values: (number | null)[];
  /** Ring markers at these values (same length as `values`), e.g. tested singles. */
  markers?: (number | null)[];
}

const COLOR = { 1: 'var(--series-1)', 2: 'var(--series-2)', 3: 'var(--series-3)' } as const;
const M = { top: 12, right: 76, bottom: 26, left: 48 };
const HEIGHT = 220;

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

const shortDate = (date: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

export function LineChart({
  title,
  dates,
  series,
  format,
  markerLabel,
  empty = 'Nothing logged in this range.',
  dateLabel = shortDate,
}: {
  title: string;
  /** ISO dates, ascending, shared by every series. */
  dates: string[];
  series: Series[];
  format: (value: number) => string;
  /** What a ring marker means, for the legend and table ("Tested single"). */
  markerLabel?: string;
  empty?: string;
  /** How a point's date reads in the tooltip and table (weekly charts say "Week of …"). */
  dateLabel?: (date: string) => string;
}) {
  const headingId = useId();
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  /** Read aloud only after a key press, never on pointer moves. */
  const [spoken, setSpoken] = useState('');

  const all = series
    .flatMap((s) => [...s.values, ...(s.markers ?? [])])
    .filter((v): v is number => v !== null);
  const hasData = all.length > 0 && dates.length > 0;
  // New dates or series (another lift, range or person): drop a readout into the old ones.
  const signature = `${dates.join(',')}|${series.map((s) => `${s.id}:${s.values.join(',')}`).join(';')}`;
  const [seen, setSeen] = useState(signature);
  if (seen !== signature) {
    setSeen(signature);
    setActive(null);
  }

  const plotW = width - M.left - M.right;
  const plotH = HEIGHT - M.top - M.bottom;
  const first = dates.length ? dayNumber(dates[0] ?? '') : 0;
  const last = dates.length ? dayNumber(dates[dates.length - 1] ?? '') : 1;
  const x = (i: number) =>
    M.left +
    (last === first ? plotW / 2 : ((dayNumber(dates[i] ?? '') - first) / (last - first)) * plotW);
  const rawLo = Math.min(...all);
  const rawHi = Math.max(...all);
  const pad = (rawHi - rawLo || Math.abs(rawHi) || 1) * 0.08;
  const yTicks = hasData ? ticks(rawLo - pad, rawHi + pad) : [];
  const lo = Math.min(rawLo - pad, ...yTicks);
  const hi = Math.max(rawHi + pad, ...yTicks);
  const y = (v: number) => M.top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;

  const xTickIdx = xTickIndexes(dates.map(dayNumber), x);

  // The readout's point: the tapped date, else the latest with anything to show.
  const latest = (() => {
    for (let i = dates.length - 1; i >= 0; i -= 1) {
      if (series.some((s) => (s.values[i] ?? null) !== null || (s.markers?.[i] ?? null) !== null))
        return i;
    }
    return dates.length - 1;
  })();
  const shown = active ?? latest;

  // A tap anywhere off the chart puts the readout back on the latest point.
  const svgRef = useRef<SVGSVGElement>(null);
  const tapped = active !== null;
  useEffect(() => {
    if (!tapped) return;
    const away = (e: Event) => {
      if (!(e.target instanceof Node) || !svgRef.current?.contains(e.target)) setActive(null);
    };
    document.addEventListener('pointerdown', away);
    return () => {
      document.removeEventListener('pointerdown', away);
    };
  }, [tapped]);

  // End labels: the last value of each series, nudged apart so they never overlap.
  const ends = series
    .map((s) => {
      let i = s.values.length - 1;
      while (i >= 0 && s.values[i] === null) i -= 1;
      const v = i >= 0 ? s.values[i] : null;
      return v === null || v === undefined ? null : { s, i, y: y(v), v };
    })
    .filter((e) => e !== null)
    .sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k += 1) {
    const prev = ends[k - 1];
    const cur = ends[k];
    if (prev && cur && cur.y - prev.y < 16) cur.y = prev.y + 16;
  }
  for (let k = ends.length - 1; k >= 0; k -= 1) {
    const cur = ends[k];
    const below = ends[k + 1];
    if (!cur) continue;
    const limit = below ? below.y - 16 : M.top + plotH;
    if (cur.y > limit) cur.y = limit;
  }

  function nearest(clientX: number, svg: SVGSVGElement) {
    const left = svg.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < dates.length; i += 1) {
      if (Math.abs(x(i) - (clientX - left)) < Math.abs(x(best) - (clientX - left))) best = i;
    }
    return best;
  }
  const onPointer = (e: PointerEvent<SVGSVGElement>) => {
    setActive(nearest(e.clientX, e.currentTarget));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.key === 'ArrowLeft' ? -1 : 1;
    const next = Math.min(dates.length - 1, Math.max(0, (active ?? dates.length - 1) + step));
    setActive(next);
    setSpoken(
      `${dateLabel(dates[next] ?? '')}: ${series
        .map((s) => {
          const v = s.values[next];
          const m = s.markers?.[next];
          const ring =
            m !== null && m !== undefined && markerLabel
              ? `, ${markerLabel.toLowerCase()} ${format(m)}`
              : '';
          return `${s.label} ${v === null || v === undefined ? 'none' : format(v)}${ring}`;
        })
        .join(', ')}`,
    );
  };

  return (
    <figure aria-labelledby={headingId} className="flex flex-col gap-2">
      <figcaption id={headingId} className="font-semibold">
        {title}
      </figcaption>
      {series.length >= 2 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-small text-iron-2">
          {series.map((s) => (
            <li key={s.id} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-0.5 w-4 rounded"
                style={{ background: COLOR[s.slot] }}
              />
              {s.label}
            </li>
          ))}
          {markerLabel && (
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-full border-2 border-iron-2" />
              {markerLabel}
            </li>
          )}
        </ul>
      )}
      <div ref={ref}>
        {hasData && (
          <div data-readout aria-hidden="true" className="text-small">
            <p className="text-iron-2">
              {active === null ? 'Latest: ' : ''}
              {dateLabel(dates[shown] ?? '')}
            </p>
            {series.map((s) => {
              const v = s.values[shown];
              const m = s.markers?.[shown];
              return (
                <p key={s.id} className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-0.5 w-3 shrink-0 rounded"
                    style={{ background: COLOR[s.slot] }}
                  />
                  <span className="font-semibold tabular-nums">
                    {v === null || v === undefined ? '–' : format(v)}
                  </span>
                  <span className="truncate text-iron-2">
                    {s.label}
                    {m !== null && m !== undefined && markerLabel
                      ? `, ${markerLabel.toLowerCase()} ${format(m)}`
                      : ''}
                  </span>
                </p>
              );
            })}
          </div>
        )}
        {!hasData ? (
          <p className="py-8 text-center text-iron-2">{empty}</p>
        ) : (
          <svg
            ref={svgRef}
            width={width}
            height={HEIGHT}
            role="img"
            tabIndex={0}
            aria-label={`${title}. Use the left and right arrow keys to read each date, or open the table.`}
            className="touch-pan-y rounded-md outline-offset-2"
            onPointerMove={onPointer}
            onPointerDown={(e) => {
              // A finger tap shouldn't focus the chart: focusing lets the phone scroll it into
              // view under the finger, which slid the readout to another point on a first tap.
              if (e.pointerType !== 'mouse') e.preventDefault();
              onPointer(e);
            }}
            onPointerLeave={(e) => {
              // A finger lifting also "leaves": keep a tapped point's values up until the next
              // tap, and only clear when a mouse moves off.
              if (e.pointerType === 'mouse') setActive(null);
            }}
            onFocus={() => {
              // A mouse click focuses the chart after the pointer picked a point: keep that point.
              setActive((a) => a ?? dates.length - 1);
            }}
            onBlur={() => {
              setActive(null);
            }}
            onKeyDown={onKey}
          >
            {yTicks.map((t) => (
              <g key={t}>
                <line
                  x1={M.left}
                  x2={M.left + plotW}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="var(--hairline)"
                />
                <text
                  x={M.left - 6}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  fontSize="12"
                  fill="var(--iron-2)"
                  className="tabular-nums"
                >
                  {format(t)}
                </text>
              </g>
            ))}
            {xTickIdx.map((i) => (
              <text
                key={i}
                x={x(i)}
                y={HEIGHT - 6}
                fontSize="12"
                fill="var(--iron-2)"
                textAnchor={i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle'}
              >
                {shortDate(dates[i] ?? '')}
              </text>
            ))}
            {series.map((s) => {
              const pts = s.values.flatMap((v, i) => (v === null ? [] : [[x(i), y(v)] as const]));
              const dots = pts.length <= 40;
              return (
                <g key={s.id}>
                  <polyline
                    points={pts.map(([px, py]) => `${String(px)},${String(py)}`).join(' ')}
                    fill="none"
                    stroke={COLOR[s.slot]}
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {dots &&
                    pts.map(([px, py]) => (
                      <circle
                        key={`${String(px)}-${String(py)}`}
                        cx={px}
                        cy={py}
                        r="3"
                        fill={COLOR[s.slot]}
                        stroke="var(--surface)"
                        strokeWidth="2"
                      />
                    ))}
                </g>
              );
            })}
            {/* Rings go on top of every line, so another series can't draw over them. */}
            {series.map((s) =>
              s.markers?.map((m, i) =>
                m === null ? null : (
                  <circle
                    key={`${s.id}-m${String(i)}`}
                    data-marker={s.id}
                    cx={x(i)}
                    cy={y(m)}
                    r="5"
                    fill="var(--surface)"
                    stroke={COLOR[s.slot]}
                    strokeWidth="2"
                  />
                ),
              ),
            )}
            {ends.map((e) => (
              <g key={e.s.id}>
                <line
                  x1={M.left + plotW + 6}
                  x2={M.left + plotW + 14}
                  y1={e.y}
                  y2={e.y}
                  stroke={COLOR[e.s.slot]}
                  strokeWidth="2"
                />
                <text x={M.left + plotW + 18} y={e.y} dy="0.32em" fontSize="12" fill="var(--iron)">
                  {series.length >= 2 ? e.s.label : format(e.v)}
                </text>
              </g>
            ))}
            {active !== null && (
              <line
                x1={x(active)}
                x2={x(active)}
                y1={M.top}
                y2={M.top + plotH}
                stroke="var(--iron-2)"
                strokeWidth="1"
              />
            )}
          </svg>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {spoken}
      </p>
      {hasData && (
        <div>
          <button
            type="button"
            aria-expanded={table}
            className="min-h-11 font-semibold text-plate-blue underline-offset-4 hover:underline"
            onClick={() => {
              setTable(!table);
            }}
          >
            {table ? 'Hide the table' : 'Show as a table'}
          </button>
          {table && (
            <div className="max-h-80 overflow-auto rounded-md border border-hairline">
              <table className="w-full text-small tabular-nums">
                <caption className="sr-only">{title}</caption>
                <thead className="sticky top-0 bg-surface">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-left">
                      Date
                    </th>
                    {series.map((s) => (
                      <th key={s.id} scope="col" className="px-3 py-2 text-right">
                        {s.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {dates
                    .map((d, i) => ({ d, i }))
                    .filter(({ i }) =>
                      series.some((s) => s.values[i] !== null || (s.markers?.[i] ?? null) !== null),
                    )
                    .reverse()
                    .map(({ d, i }) => (
                      <tr key={d} className="border-t border-hairline">
                        <th scope="row" className="px-3 py-1.5 text-left font-normal">
                          {dateLabel(d)}
                        </th>
                        {series.map((s) => {
                          const v = s.values[i];
                          const m = s.markers?.[i];
                          return (
                            <td key={s.id} className="px-3 py-1.5 text-right">
                              {v === null || v === undefined ? '–' : format(v)}
                              {m !== null && m !== undefined && markerLabel
                                ? ` (${markerLabel.toLowerCase()} ${format(m)})`
                                : ''}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
