/**
 * Bodyweight over time for the Weight chart (spec part 6): daily points or a 7-day average, in
 * the chosen unit, as absolute weight or % change since the first point in the range.
 */
import type { Unit } from './commonSchemas.js';
import { addDays } from './days.js';
import type { DayLog } from './schemas.js';
import { fromKg, toKg } from './units.js';

export interface WeightPoint {
  date: string;
  value: number;
}

export interface SeriesOptions {
  from: string | null;
  to: string;
  unit: Unit;
  smoothing: 'daily' | 'avg7';
  mode: 'absolute' | 'percent';
}

/**
 * One person's series. avg7 averages the logged weights in the 7 days ending on each logged day
 * (days without a weight are skipped, not counted as zero). Percent is change from the first
 * point of the range.
 */
export function weightSeries(days: readonly DayLog[], o: SeriesOptions): WeightPoint[] {
  const logged = days
    // A bodyweight of 0 is a typo, not a weight; it would also break the % change base.
    .flatMap((d) =>
      d.bodyweight && d.bodyweight.value > 0 ? [{ date: d.date, kg: toKg(d.bodyweight) }] : [],
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const inRange = logged.filter((p) => (o.from === null || p.date >= o.from) && p.date <= o.to);
  const kgPoints = inRange.map((p) => {
    if (o.smoothing === 'daily') return { date: p.date, kg: p.kg };
    const start = addDays(p.date, -6);
    const window = logged.filter((q) => q.date >= start && q.date <= p.date);
    return { date: p.date, kg: window.reduce((a, q) => a + q.kg, 0) / window.length };
  });
  const base = kgPoints[0]?.kg;
  return kgPoints.map((p) => ({
    date: p.date,
    value:
      o.mode === 'percent' && base !== undefined
        ? ((p.kg - base) / base) * 100
        : fromKg(p.kg, o.unit),
  }));
}
