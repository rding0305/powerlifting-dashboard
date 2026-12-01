import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LineChart } from './LineChart';
import { xTickIndexes } from './useWidth';

/** The readout above the plot (the axis labels hold the same text, so read the readout itself). */
const readout = (c: HTMLElement) => c.querySelector('[data-readout]')?.textContent ?? null;

const props = {
  title: 'Bodyweight (lb)',
  dates: ['2026-09-01', '2026-10-01', '2026-11-01'],
  series: [{ id: 'a', label: 'Raymond', slot: 1 as const, values: [220, 218, 216] }],
  format: (v: number) => v.toFixed(1),
};

describe('LineChart', () => {
  it('reads the tapped date on the first tap, not the last one, and keeps it after the finger lifts', () => {
    const { container } = render(<LineChart {...props} />);
    const chart = screen.getByRole('img', { name: /^Bodyweight/ });
    // The plot starts at 48 px: a tap there is the first date. Focus follows the tap.
    fireEvent.pointerDown(chart, { clientX: 50, pointerType: 'touch' });
    fireEvent.focus(chart);
    fireEvent.pointerLeave(chart, { pointerType: 'touch' });
    expect(readout(container)).toMatch(/^Sep 1.*220\.0/);
  });

  it('shows the latest point above the plot until a date is tapped', () => {
    const { container } = render(<LineChart {...props} />);
    expect(readout(container)).toMatch(/^Latest: Nov 1.*216\.0/);
    // It sits before the chart, not over it.
    const box = container.querySelector('[data-readout]');
    const svg = container.querySelector('svg');
    expect(
      box && svg && box.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('goes back to the latest point when the finger taps off the chart', () => {
    const { container } = render(
      <div>
        <LineChart {...props} />
        <p>Elsewhere</p>
      </div>,
    );
    const chart = screen.getByRole('img', { name: /^Bodyweight/ });
    fireEvent.pointerDown(chart, { clientX: 50, pointerType: 'touch' });
    expect(readout(container)).toMatch(/^Sep 1/);
    fireEvent.pointerDown(screen.getByText('Elsewhere'), { pointerType: 'touch' });
    expect(readout(container)).toMatch(/^Latest: Nov 1/);
  });

  it('goes back to the latest point when the data changes', () => {
    const { container, rerender } = render(<LineChart {...props} />);
    const chart = screen.getByRole('img', { name: /^Bodyweight/ });
    fireEvent.pointerDown(chart, { clientX: 50, pointerType: 'touch' });
    expect(readout(container)).toMatch(/220\.0/);
    rerender(
      <LineChart
        {...props}
        series={[{ id: 'b', label: 'Koby', slot: 2, values: [180, 181, 182] }]}
      />,
    );
    expect(readout(container)).toMatch(/^Latest: Nov 1.*182\.0/);
  });

  it('shows a tested single in the readout and draws every ring above every line', () => {
    const { container } = render(
      <LineChart
        {...props}
        markerLabel="Tested single"
        series={[
          {
            id: 'none',
            label: 'No stiff',
            slot: 1,
            values: [300, null, 310],
            markers: [null, 345, null],
          },
          {
            id: 'stiff',
            label: 'Stiff',
            slot: 2,
            values: [340, 350, 352],
            markers: [null, 369.3, null],
          },
        ]}
      />,
    );
    const chart = screen.getByRole('img', { name: /^Bodyweight/ });
    // jsdom has no layout, so the chart is drawn at its fallback width; the middle date is the
    // middle of the plot.
    const svg = container.querySelector('svg');
    const width = Number(svg?.getAttribute('width'));
    fireEvent.pointerDown(chart, { clientX: 48 + (width - 48 - 76) / 2, pointerType: 'touch' });
    expect(readout(container)).toContain('No stiff, tested single 345.0');
    expect(readout(container)).toContain('Stiff, tested single 369.3');
    const shapes = [...(svg?.querySelectorAll('polyline, circle[data-marker]') ?? [])];
    const lastLine = shapes.map((s) => s.tagName).lastIndexOf('polyline');
    const firstRing = shapes.findIndex((s) => s.hasAttribute('data-marker'));
    expect(firstRing).toBeGreaterThan(lastLine);
  });

  it('doesn’t let a finger tap focus the chart (focusing scrolled it under the finger)', () => {
    render(<LineChart {...props} />);
    const chart = screen.getByRole('img', { name: /^Bodyweight/ });
    // fireEvent returns false when the handler prevented the default (no focus, no scroll).
    expect(fireEvent.pointerDown(chart, { clientX: 50, pointerType: 'touch' })).toBe(false);
    expect(fireEvent.pointerDown(chart, { clientX: 50, pointerType: 'mouse' })).toBe(true);
  });
});

describe('xTickIndexes', () => {
  // 300 px of plot from day 0 to day 300: one pixel a day.
  const at = (days: number[]) => xTickIndexes(days, (i) => days[i] ?? 0);

  it('spaces labels by time, not by how many points there are', () => {
    // Daily weights for 60 days, a long gap, then three more: labels by count bunched at the end.
    const days = [...Array.from({ length: 60 }, (_, i) => i), 280, 290, 300];
    const ticks = at(days).map((i) => days[i] ?? 0);
    expect(ticks[0]).toBe(0);
    expect(ticks.at(-1)).toBe(300);
    for (let k = 1; k < ticks.length; k += 1) {
      expect((ticks[k] ?? 0) - (ticks[k - 1] ?? 0)).toBeGreaterThanOrEqual(72);
    }
  });

  it('drops a label that would run into the last one, keeping first and last', () => {
    const days = [0, 100, 280, 300];
    expect(at(days)).toEqual([0, 1, 3]);
  });
});
