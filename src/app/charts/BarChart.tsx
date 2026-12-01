/**
 * Weekly bars for one series (working sets per week): thin rounded bars from zero and a table
 * view. The readout above the bars, never over them, shows the latest week until a bar is tapped
 * (or hovered, or reached with the arrow keys); a tap off the chart goes back to the latest.
 */
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { SERIES_COLOR, ticks, useTapAway, useWidth } from './useWidth';

const M = { top: 10, right: 12, bottom: 24, left: 36 };
const HEIGHT = 150;

export function BarChart({
  title,
  dates,
  values,
  slot,
  dateLabel,
  unit,
}: {
  title: string;
  dates: string[];
  values: number[];
  slot: 1 | 2 | 3;
  dateLabel: (date: string) => string;
  /** What a value counts ("sets"). */
  unit: string;
}) {
  const headingId = useId();
  const [ref, width] = useWidth();
  const [table, setTable] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const [spoken, setSpoken] = useState('');
  const plotW = width - M.left - M.right;
  const plotH = HEIGHT - M.top - M.bottom;
  const hi = Math.max(1, ...values);
  const yTicks = ticks(0, hi);
  const top = Math.max(hi, ...yTicks);
  const y = (v: number) => M.top + plotH - (v / top) * plotH;
  const step = dates.length ? plotW / dates.length : plotW;
  const bar = Math.max(2, Math.min(18, step - 2));
  const labelIdx =
    dates.length <= 1 ? [0] : [0, Math.floor((dates.length - 1) / 2), dates.length - 1];
  const has = values.some((v) => v > 0);
  // New weeks or values: drop a readout that pointed into the old ones.
  const signature = `${dates.join(',')}|${values.join(',')}`;
  const [seen, setSeen] = useState(signature);
  if (seen !== signature) {
    setSeen(signature);
    setActive(null);
  }
  const text = (i: number) => `${dateLabel(dates[i] ?? '')}: ${String(values[i] ?? 0)} ${unit}`;
  const onPointer = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const i = Math.floor((px - M.left) / step);
    setActive(i >= 0 && i < dates.length ? i : null);
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = Math.min(
      dates.length - 1,
      Math.max(0, (active ?? dates.length - 1) + (e.key === 'ArrowLeft' ? -1 : 1)),
    );
    setActive(next);
    setSpoken(text(next));
  };
  const svgRef = useRef<SVGSVGElement>(null);
  useTapAway(active !== null, svgRef, () => {
    setActive(null);
  });
  const shown = active ?? dates.length - 1;
  return (
    <figure aria-labelledby={headingId} className="flex flex-col gap-2">
      <figcaption id={headingId} className="font-semibold">
        {title}
      </figcaption>
      <div ref={ref} className="w-full">
        {has && (
          <div data-readout aria-hidden="true" className="text-small">
            <p className="text-iron-2">
              {active === null ? 'Latest: ' : ''}
              {dateLabel(dates[shown] ?? '')}
            </p>
            <p className="font-semibold tabular-nums">
              {values[shown] ?? 0} {unit}
            </p>
          </div>
        )}
        {!has ? (
          <p className="text-iron-2">Nothing logged in this range.</p>
        ) : (
          <svg
            ref={svgRef}
            width={width}
            height={HEIGHT}
            role="img"
            tabIndex={0}
            aria-label={`${title}. Tap a bar, or use the left and right arrow keys, to read a week; or open the table.`}
            className="touch-pan-y rounded-md outline-offset-2"
            onPointerDown={(e) => {
              // A finger tap shouldn't focus the chart: focusing lets the phone scroll it into
              // view under the finger, which slid the readout to another point on a first tap.
              if (e.pointerType !== 'mouse') e.preventDefault();
              onPointer(e);
            }}
            onPointerMove={(e) => {
              if (e.pointerType === 'mouse') onPointer(e);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setActive(null);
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
                  fontSize="11"
                  fill="var(--iron-2)"
                >
                  {t}
                </text>
              </g>
            ))}
            {values.map((v, i) =>
              v > 0 ? (
                <rect
                  key={dates[i]}
                  x={M.left + i * step + (step - bar) / 2}
                  y={y(v)}
                  width={bar}
                  height={y(0) - y(v)}
                  rx={Math.min(2, bar / 2)}
                  fill={SERIES_COLOR[slot]}
                  stroke={i === active ? 'var(--iron)' : 'none'}
                  strokeWidth="2"
                />
              ) : null,
            )}
            {labelIdx.map((i) => (
              <text
                key={i}
                x={M.left + i * step + step / 2}
                y={HEIGHT - 6}
                textAnchor={i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle'}
                fontSize="11"
                fill="var(--iron-2)"
              >
                {dateLabel(dates[i] ?? '').replace('Week of ', '')}
              </text>
            ))}
            {active !== null && (values[active] ?? 0) === 0 && (
              <line
                x1={M.left + active * step + step / 2}
                x2={M.left + active * step + step / 2}
                y1={M.top}
                y2={M.top + plotH}
                stroke="var(--iron-2)"
              />
            )}
          </svg>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {spoken}
      </p>
      {has && (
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
                      Week
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      {unit}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dates
                    .map((d, i) => ({ d, v: values[i] ?? 0 }))
                    .reverse()
                    .map(({ d, v }) => (
                      <tr key={d} className="border-t border-hairline">
                        <th scope="row" className="px-3 py-1.5 text-left font-normal">
                          {dateLabel(d)}
                        </th>
                        <td className="px-3 py-1.5 text-right">{v}</td>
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
