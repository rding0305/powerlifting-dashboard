/**
 * Weekly bars for one series (working sets per week): thin rounded bars from zero, a tooltip per
 * bar, the latest value labelled, and a table view.
 */
import { useId, useState } from 'react';
import { SERIES_COLOR, ticks, useWidth } from './useWidth';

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
  return (
    <figure aria-labelledby={headingId} className="flex flex-col gap-2">
      <figcaption id={headingId} className="font-semibold">
        {title}
      </figcaption>
      <div ref={ref} className="w-full">
        {!has ? (
          <p className="text-iron-2">Nothing logged in this range.</p>
        ) : (
          <svg width={width} height={HEIGHT} role="img" aria-label={title}>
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
                >
                  <title>{`${dateLabel(dates[i] ?? '')}: ${String(v)} ${unit}`}</title>
                </rect>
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
          </svg>
        )}
      </div>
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
