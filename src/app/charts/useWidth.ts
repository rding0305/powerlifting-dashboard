import { useEffect, useRef, useState, type RefObject } from 'react';

/** The container's real width, so charts draw at it and text never scales. */
export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(340);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(240, Math.round(entry.contentRect.width)));
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);
  return [ref, width] as const;
}

/**
 * While a point is picked, a tap or click anywhere off the chart drops it. A phone never focuses
 * the chart on a tap (see the charts' pointerdown), so blur alone can't close the readout there.
 */
export function useTapAway(
  picked: boolean,
  chart: RefObject<SVGSVGElement | null>,
  drop: () => void,
): void {
  const dropRef = useRef(drop);
  useEffect(() => {
    dropRef.current = drop;
  });
  useEffect(() => {
    if (!picked) return;
    const away = (e: Event) => {
      if (!(e.target instanceof Node) || !chart.current?.contains(e.target)) dropRef.current();
    };
    document.addEventListener('pointerdown', away);
    return () => {
      document.removeEventListener('pointerdown', away);
    };
  }, [picked, chart]);
}

/** About four round tick values covering [lo, hi]. */
export function ticks(lo: number, hi: number): number[] {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) {
    out.push(Math.round(v * 1e6) / 1e6);
  }
  return out;
}

export const SERIES_COLOR = {
  1: 'var(--series-1)',
  2: 'var(--series-2)',
  3: 'var(--series-3)',
} as const;

/** Room an x-axis date label needs from its neighbour so two never run together. */
const TICK_GAP = 72;

/**
 * Up to four x-axis labels, spaced evenly in time (not by point count, which bunches them where
 * points are dense), each at the date nearest its place. A label too close to one already kept is
 * dropped; the first and last dates always keep theirs (a middle one is only kept with
 * room on both sides).
 */
export function xTickIndexes(days: number[], x: (i: number) => number): number[] {
  const n = days.length;
  if (n <= 1) return [0];
  const start = days[0] ?? 0;
  const span = (days[n - 1] ?? 0) - start;
  const near = (target: number) => {
    let best = 0;
    for (let i = 1; i < n; i += 1) {
      if (Math.abs((days[i] ?? 0) - target) < Math.abs((days[best] ?? 0) - target)) best = i;
    }
    return best;
  };
  const middle = [1, 2].map((k) => near(start + (span * k) / 3));
  const kept = [0];
  for (const i of middle) {
    const prev = kept[kept.length - 1] ?? 0;
    if (i > prev && x(i) - x(prev) >= TICK_GAP && x(n - 1) - x(i) >= TICK_GAP) kept.push(i);
  }
  kept.push(n - 1);
  return kept;
}
