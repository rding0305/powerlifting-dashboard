import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LineChart } from './LineChart';

/** The tapped point's box (the axis labels hold the same text, so read the box itself). */
const readout = (c: HTMLElement) =>
  c.querySelector('div.absolute[aria-hidden="true"]')?.textContent ?? null;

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

  it('drops the readout when the data changes', () => {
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
    expect(readout(container)).toBeNull();
  });

  it('doesn’t let a finger tap focus the chart (focusing scrolled it under the finger)', () => {
    render(<LineChart {...props} />);
    const chart = screen.getByRole('img', { name: /^Bodyweight/ });
    // fireEvent returns false when the handler prevented the default (no focus, no scroll).
    expect(fireEvent.pointerDown(chart, { clientX: 50, pointerType: 'touch' })).toBe(false);
    expect(fireEvent.pointerDown(chart, { clientX: 50, pointerType: 'mouse' })).toBe(true);
  });
});
