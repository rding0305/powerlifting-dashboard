import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ScatterChart } from './ScatterChart';

const readout = (c: HTMLElement) => c.querySelector('[data-readout]')?.textContent ?? null;

const props = {
  title: 'Rep time against load',
  xLabel: 'Load (lb)',
  yLabel: 'Rep time (s)',
  formatX: (v: number) => String(v),
  formatY: (v: number) => `${v.toFixed(2)} s`,
  groups: [
    {
      id: 'a',
      label: 'Singles',
      slot: 1 as const,
      shape: 'circle' as const,
      points: [{ x: 300, y: 1.2, label: 'Nov 18, 2026' }],
    },
  ],
};

describe('ScatterChart', () => {
  it('reads a tapped point above the plot and clears it on a tap off the chart', () => {
    const { container } = render(
      <div>
        <ScatterChart {...props} />
        <p>Elsewhere</p>
      </div>,
    );
    expect(readout(container)).toBe('Tap a point to read it.');
    const box = container.querySelector('[data-readout]');
    const svg = container.querySelector('svg[role="img"]');
    expect(
      box && svg && box.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // One point sits in the middle of the plot; tap right on it.
    const circle = container.querySelector('svg[role="img"] circle');
    fireEvent.pointerDown(screen.getByRole('img', { name: /^Rep time/ }), {
      clientX: Number(circle?.getAttribute('cx')),
      clientY: Number(circle?.getAttribute('cy')),
      pointerType: 'touch',
    });
    expect(readout(container)).toBe('Nov 18, 2026300 · 1.20 s');
    fireEvent.pointerDown(screen.getByText('Elsewhere'), { pointerType: 'touch' });
    expect(readout(container)).toBe('Tap a point to read it.');
  });
});
