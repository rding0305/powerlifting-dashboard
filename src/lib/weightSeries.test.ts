import { describe, expect, it } from 'vitest';
import type { DayLog } from './schemas.js';
import { weightSeries } from './weightSeries.js';

const d = (date: string, value?: number, unit: 'lb' | 'kg' = 'lb'): DayLog => ({
  athleteId: 'a',
  date,
  firstEntered: {},
  ...(value === undefined ? {} : { bodyweight: { value, unit } }),
});

const days = [
  d('2026-11-01', 200),
  d('2026-11-02'),
  d('2026-11-03', 202),
  d('2026-11-08', 204),
  d('2026-11-09', 95, 'kg'),
];

describe('weightSeries', () => {
  it('returns logged days only, in order, in the chosen unit', () => {
    const s = weightSeries(days, {
      from: null,
      to: '2026-11-30',
      unit: 'lb',
      smoothing: 'daily',
      mode: 'absolute',
    });
    expect(s.map((p) => p.date)).toEqual(['2026-11-01', '2026-11-03', '2026-11-08', '2026-11-09']);
    expect(s[3]?.value).toBeCloseTo(209.439, 2);
  });

  it('averages the logged weights of the 7 days ending on each point, skipping gaps', () => {
    const s = weightSeries(days, {
      from: '2026-11-03',
      to: '2026-11-08',
      unit: 'lb',
      smoothing: 'avg7',
      mode: 'absolute',
    });
    expect(s[0]?.value).toBeCloseTo(201, 9); // 200 and 202
    expect(s[1]?.value).toBeCloseTo(203, 9); // 202 and 204 (the 1st is outside the window)
  });

  it('shows % change since the first point of the range, the same in any unit', () => {
    const s = weightSeries(days, {
      from: '2026-11-01',
      to: '2026-11-03',
      unit: 'kg',
      smoothing: 'daily',
      mode: 'percent',
    });
    expect(s.map((p) => Math.round(p.value * 100) / 100)).toEqual([0, 1]);
  });

  it('is empty when nothing was logged', () => {
    expect(
      weightSeries([d('2026-11-02')], {
        from: null,
        to: '2026-11-30',
        unit: 'lb',
        smoothing: 'daily',
        mode: 'percent',
      }),
    ).toEqual([]);
  });
});
