import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScreenErrorBoundary } from './ScreenErrorBoundary';

function Broken(): never {
  throw new Error('chunk failed to load');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ScreenErrorBoundary', () => {
  it('shows a reload instead of a blank app when a screen fails, and recovers on a new address', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { rerender } = render(
      <ScreenErrorBoundary resetKey="/progress">
        <Broken />
      </ScreenErrorBoundary>,
    );
    expect(screen.getByText(/This screen couldn’t load/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
    rerender(
      <ScreenErrorBoundary resetKey="/today">
        <p>Today</p>
      </ScreenErrorBoundary>,
    );
    expect(screen.getByText('Today')).toBeVisible();
  });
});
