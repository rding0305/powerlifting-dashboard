import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BarChart } from './BarChart';

const readout = (c: HTMLElement) => c.querySelector('[data-readout]')?.textContent ?? null;

const props = {
  title: 'Squat working sets',
  dates: ['2026-11-16', '2026-11-23', '2026-11-30'],
  values: [9, 12, 6],
  slot: 1 as const,
  dateLabel: (d: string) => `Week of ${d}`,
  unit: 'sets',
};

describe('BarChart', () => {
  it('shows the latest week above the bars, the tapped one after a tap, and the latest again after a tap off the chart', () => {
    const { container } = render(
      <div>
        <BarChart {...props} />
        <p>Elsewhere</p>
      </div>,
    );
    expect(readout(container)).toBe('Latest: Week of 2026-11-306 sets');
    const box = container.querySelector('[data-readout]');
    const svg = container.querySelector('svg');
    expect(
      box && svg && box.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Bars start at 36 px: a tap just inside is the first week.
    fireEvent.pointerDown(screen.getByRole('img'), { clientX: 40, pointerType: 'touch' });
    expect(readout(container)).toBe('Week of 2026-11-169 sets');
    fireEvent.pointerDown(screen.getByText('Elsewhere'), { pointerType: 'touch' });
    expect(readout(container)).toBe('Latest: Week of 2026-11-306 sets');
  });
});
