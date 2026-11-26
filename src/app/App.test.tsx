import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('App placeholder', () => {
  it('names the app in its main heading', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Powerlifting' })).toBeInTheDocument();
  });
});
