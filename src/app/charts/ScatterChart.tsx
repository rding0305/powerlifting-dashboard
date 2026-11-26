/**
 * A small SVG scatter chart (load against rep time): up to two groups told apart by colour and
 * by shape (circle, square), a tooltip on each point, a legend, and a table view.
 */
import { useId, useState } from 'react';
import { SERIES_COLOR, ticks, useWidth } from './useWidth';

export interface ScatterPoint {
  x: number;
  y: number;
  /** Shown in the tooltip and table ("Nov 18"). */
  label: string;
}
export interface ScatterGroup {
  id: string;
  label: string;
  slot: 1 | 2 | 3;
  shape: 'circle' | 'square';
  points: ScatterPoint[];
}

const M = { top: 10, right: 12, bottom: 34, left: 48 };
const HEIGHT = 220;

export function ScatterChart({
  title,
  groups,
  xLabel,
  yLabel,
  formatX,
  formatY,
  empty = 'Nothing timed in this range.',
}: {
  title: string;
  groups: ScatterGroup[];
  xLabel: string;
  yLabel: string;
  formatX: (v: number) => string;
  formatY: (v: number) => string;
  empty?: string;
}) {
  const headingId = useId();
  const [ref, width] = useWidth();
  const [table, setTable] = useState(false);
  const all = groups.flatMap((g) => g.points);
  const shown = groups.filter((g) => g.points.length > 0);
  const plotW = width - M.left - M.right;
  const plotH = HEIGHT - M.top - M.bottom;
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const xPad = (Math.max(...xs) - Math.min(...xs) || 10) * 0.06;
  const yPad = (Math.max(...ys) - Math.min(...ys) || 0.2) * 0.08;
  const xTicks = all.length ? ticks(Math.min(...xs) - xPad, Math.max(...xs) + xPad) : [];
  const yTicks = all.length ? ticks(Math.min(...ys) - yPad, Math.max(...ys) + yPad) : [];
  const xLo = Math.min(...xTicks, ...xs);
  const xHi = Math.max(...xTicks, ...xs);
  const yLo = Math.min(...yTicks, ...ys);
  const yHi = Math.max(...yTicks, ...ys);
  const x = (v: number) => M.left + ((v - xLo) / (xHi - xLo || 1)) * plotW;
  const y = (v: number) => M.top + plotH - ((v - yLo) / (yHi - yLo || 1)) * plotH;

  return (
    <figure aria-labelledby={headingId} className="flex flex-col gap-2">
      <figcaption id={headingId} className="font-semibold">
        {title}
      </figcaption>
      {shown.length >= 2 && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-small text-iron-2">
          {shown.map((g) => (
            <span key={g.id} className="inline-flex items-center gap-1.5">
              <svg width="10" height="10" aria-hidden="true">
                {g.shape === 'square' ? (
                  <rect x="1" y="1" width="8" height="8" rx="1" fill={SERIES_COLOR[g.slot]} />
                ) : (
                  <circle cx="5" cy="5" r="4" fill={SERIES_COLOR[g.slot]} />
                )}
              </svg>
              {g.label}
            </span>
          ))}
        </p>
      )}
      <div ref={ref} className="w-full">
        {all.length === 0 ? (
          <p className="text-iron-2">{empty}</p>
        ) : (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={`${title}. ${xLabel} across, ${yLabel} up.`}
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
                  {formatY(t)}
                </text>
              </g>
            ))}
            {xTicks.map((t) => (
              <text
                key={t}
                x={x(t)}
                y={HEIGHT - 18}
                textAnchor="middle"
                fontSize="11"
                fill="var(--iron-2)"
              >
                {formatX(t)}
              </text>
            ))}
            <text
              x={M.left + plotW}
              y={HEIGHT - 3}
              textAnchor="end"
              fontSize="11"
              fill="var(--iron-2)"
            >
              {xLabel}
            </text>
            {groups.map((g) =>
              g.points.map((p, i) => {
                const tip = `${p.label}: ${formatX(p.x)}, ${formatY(p.y)}`;
                return g.shape === 'square' ? (
                  <rect
                    key={`${g.id}${String(i)}`}
                    x={x(p.x) - 4}
                    y={y(p.y) - 4}
                    width="8"
                    height="8"
                    rx="1"
                    fill={SERIES_COLOR[g.slot]}
                    stroke="var(--surface)"
                    strokeWidth="1.5"
                  >
                    <title>{tip}</title>
                  </rect>
                ) : (
                  <circle
                    key={`${g.id}${String(i)}`}
                    cx={x(p.x)}
                    cy={y(p.y)}
                    r="4.5"
                    fill={SERIES_COLOR[g.slot]}
                    stroke="var(--surface)"
                    strokeWidth="1.5"
                  >
                    <title>{tip}</title>
                  </circle>
                );
              }),
            )}
          </svg>
        )}
      </div>
      {all.length > 0 && (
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
                    <th scope="col" className="px-3 py-2 text-right">
                      {xLabel}
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      {yLabel}
                    </th>
                    {groups.length > 1 && (
                      <th scope="col" className="px-3 py-2 text-left">
                        Group
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {groups.flatMap((g) =>
                    g.points.map((p, i) => (
                      <tr key={`${g.id}${String(i)}`} className="border-t border-hairline">
                        <th scope="row" className="px-3 py-1.5 text-left font-normal">
                          {p.label}
                        </th>
                        <td className="px-3 py-1.5 text-right">{formatX(p.x)}</td>
                        <td className="px-3 py-1.5 text-right">{formatY(p.y)}</td>
                        {groups.length > 1 && <td className="px-3 py-1.5">{g.label}</td>}
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
