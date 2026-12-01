/**
 * A small SVG scatter chart (load against rep time): up to two groups told apart by colour and
 * by shape (circle, square), an optional straight trend line per group, a legend, and a table
 * view. Tap (or hover, or arrow keys) shows the nearest point's values in the readout above the
 * plot, never over it; a tap off the chart clears it.
 */
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { SERIES_COLOR, ticks, useTapAway, useWidth } from './useWidth';

export interface ScatterPoint {
  x: number;
  y: number;
  /** Shown in the readout and table ("Nov 18, 2026"). */
  label: string;
  /** Drawn as a ring, not a filled mark (e.g. a point left out of the trend). */
  hollow?: boolean;
  /** An extra line in the readout and table ("Near max: left out"). */
  note?: string;
}
export interface ScatterGroup {
  id: string;
  label: string;
  /** A series token, or `muted` for a quiet comparison group. */
  slot: 1 | 2 | 3 | 'muted';
  shape: 'circle' | 'square';
  points: ScatterPoint[];
  /** A straight trend line through the group, drawn between two x values. */
  line?: { x1: number; y1: number; x2: number; y2: number };
}

const M = { top: 10, right: 12, bottom: 34, left: 48 };
const HEIGHT = 220;
/** How near (px) a tap or hover must land to pick a point. */
const REACH = { touch: 44, mouse: 24 };

const colorOf = (slot: ScatterGroup['slot']) =>
  slot === 'muted' ? 'var(--iron-2)' : SERIES_COLOR[slot];

export function ScatterChart({
  title,
  groups,
  xLabel,
  yLabel,
  formatX,
  formatY,
  xUnit = '',
  empty = 'Nothing timed in this range.',
}: {
  title: string;
  groups: ScatterGroup[];
  xLabel: string;
  yLabel: string;
  formatX: (v: number) => string;
  formatY: (v: number) => string;
  /** Said after an x value in the readout ("lb"); the ticks stay bare under the axis title. */
  xUnit?: string;
  empty?: string;
}) {
  const headingId = useId();
  const [ref, width] = useWidth();
  const [table, setTable] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const [spoken, setSpoken] = useState('');
  // Every point once, left to right, so arrow keys and the readout share one order.
  const flat = groups
    .flatMap((g) => g.points.map((p) => ({ g, p })))
    .sort((a, b) => a.p.x - b.p.x || a.p.y - b.p.y);
  const all = flat.map((f) => f.p);
  // New points (another lift or range): drop a readout that pointed into the old ones.
  const signature = flat.map((f) => `${f.g.id}:${String(f.p.x)}:${String(f.p.y)}`).join('|');
  const [seen, setSeen] = useState(signature);
  if (seen !== signature) {
    setSeen(signature);
    setActive(null);
  }
  const shown = groups.filter((g) => g.points.length > 0);
  const plotW = width - M.left - M.right;
  const plotH = HEIGHT - M.top - M.bottom;
  const xs = all.map((p) => p.x);
  const ys = [
    ...all.map((p) => p.y),
    ...groups.flatMap((g) => (g.line ? [g.line.y1, g.line.y2] : [])),
  ];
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

  const xText = (v: number) => `${formatX(v)}${xUnit ? ` ${xUnit}` : ''}`;
  const describe = (i: number) => {
    const f = flat[i];
    if (!f) return '';
    return `${f.p.label}${groups.length > 1 ? `, ${f.g.label}` : ''}: ${xText(f.p.x)}, ${formatY(f.p.y)}${f.p.note ? `. ${f.p.note}` : ''}`;
  };

  const onPointer = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - box.left;
    const py = e.clientY - box.top;
    let best: number | null = null;
    let dist = e.pointerType === 'mouse' ? REACH.mouse : REACH.touch;
    flat.forEach((f, i) => {
      const d = Math.hypot(x(f.p.x) - px, y(f.p.y) - py);
      if (d <= dist) {
        dist = d;
        best = i;
      }
    });
    // A mouse moving through empty space clears; a tap on empty space clears too.
    setActive(best);
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.key === 'ArrowLeft' ? -1 : 1;
    const next = Math.min(flat.length - 1, Math.max(0, (active ?? flat.length - 1) + step));
    setActive(next);
    setSpoken(describe(next));
  };

  const current = active === null ? null : (flat[active] ?? null);
  const svgRef = useRef<SVGSVGElement>(null);
  useTapAway(active !== null, svgRef, () => {
    setActive(null);
  });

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
                  <rect x="1" y="1" width="8" height="8" rx="1" fill={colorOf(g.slot)} />
                ) : (
                  <circle cx="5" cy="5" r="4" fill={colorOf(g.slot)} />
                )}
              </svg>
              {g.label}
            </span>
          ))}
        </p>
      )}
      <div ref={ref} className="w-full">
        {all.length > 0 && (
          // Three lines tall whether or not a point is picked, so the chart never jumps.
          <div data-readout aria-hidden="true" className="min-h-15 text-small">
            {current ? (
              <>
                <p className="text-iron-2">
                  {current.p.label}
                  {groups.length > 1 ? `, ${current.g.label}` : ''}
                </p>
                <p className="font-semibold tabular-nums">
                  {xText(current.p.x)} · {formatY(current.p.y)}
                </p>
                {current.p.note && <p className="text-iron-2">{current.p.note}</p>}
              </>
            ) : (
              <p className="text-iron-2">Tap a point to read it.</p>
            )}
          </div>
        )}
        {all.length === 0 ? (
          <p className="text-iron-2">{empty}</p>
        ) : (
          <svg
            ref={svgRef}
            width={width}
            height={HEIGHT}
            role="img"
            tabIndex={0}
            aria-label={`${title}. ${xLabel} across, ${yLabel} up. Tap a point, or use the left and right arrow keys, to read it; or open the table.`}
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
              g.line ? (
                <line
                  key={`line-${g.id}`}
                  x1={x(g.line.x1)}
                  y1={y(g.line.y1)}
                  x2={x(g.line.x2)}
                  y2={y(g.line.y2)}
                  stroke={colorOf(g.slot)}
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              ) : null,
            )}
            {flat.map(({ g, p }, i) => {
              const fill = p.hollow ? 'var(--surface)' : colorOf(g.slot);
              const stroke = p.hollow ? colorOf(g.slot) : 'var(--surface)';
              const width = p.hollow ? '2' : '1.5';
              return g.shape === 'square' ? (
                <rect
                  key={`${g.id}${String(i)}`}
                  x={x(p.x) - 4}
                  y={y(p.y) - 4}
                  width="8"
                  height="8"
                  rx="1"
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={width}
                />
              ) : (
                <circle
                  key={`${g.id}${String(i)}`}
                  cx={x(p.x)}
                  cy={y(p.y)}
                  r="4.5"
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={width}
                />
              );
            })}
            {current && (
              <circle
                cx={x(current.p.x)}
                cy={y(current.p.y)}
                r="9"
                fill="none"
                stroke="var(--iron)"
                strokeWidth="2"
              />
            )}
          </svg>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {spoken}
      </p>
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
                        <td className="px-3 py-1.5 text-right">
                          {formatY(p.y)}
                          {p.note && <span className="block text-iron-2">{p.note}</span>}
                        </td>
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
