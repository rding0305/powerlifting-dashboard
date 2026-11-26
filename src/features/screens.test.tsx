/**
 * Signed-in screens against a stubbed API: the name tabs, the bottom tabs and More → Athletes.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app/App';
import { expectNoAxeViolations } from '../test/axe';

interface Call {
  path: string;
  body: unknown;
}

function stubApi(base: Record<string, unknown>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string, init?: RequestInit) => {
      const raw = init?.body;
      calls.push({ path, body: typeof raw === 'string' ? (JSON.parse(raw) as unknown) : null });
      const p = path.split('?')[0];
      const body =
        p === '/api/auth/session'
          ? { authenticated: true }
          : p === '/api/data/base'
            ? base
            : p === '/api/data/sessions' || p === '/api/data/days'
              ? { records: [] }
              : p === '/api/edit/save'
                ? { id: 'new-id' }
                : null;
      return Promise.resolve(
        new Response(JSON.stringify(body ?? { error: 'Not found' }), { status: body ? 200 : 404 }),
      );
    }),
  );
  return calls;
}

const athlete = (name: string, order: number) => ({
  name,
  unit: 'lb',
  timedRep: 'last',
  archived: false,
  order,
});

const base = {
  athletes: [
    { id: 'a2', data: athlete('Koby', 1) },
    { id: 'a1', data: athlete('Raymond', 0) },
    { id: 'a3', data: { ...athlete('Ethan', 2), archived: true } },
  ],
  exercises: [],
  blocks: [],
  meets: [],
  notes: [],
  targets: [],
};

beforeEach(() => {
  window.localStorage.clear();
  window.history.pushState({}, '', '/');
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('app shell', () => {
  it('shows active athletes as name tabs in their order, and switches between them', async () => {
    stubApi(base);
    const { container } = render(<App />);
    const tabs = await screen.findByRole('group', { name: 'Athlete' });
    const buttons = within(tabs).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Raymond', 'Koby']);
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
    await userEvent.setup().click(within(tabs).getByRole('button', { name: 'Koby' }));
    expect(within(tabs).getByRole('button', { name: 'Koby' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(window.localStorage.getItem('athlete')).toBe('a2');
    await expectNoAxeViolations(container);
  });

  it('has five bottom tabs and opens each one', async () => {
    stubApi(base);
    render(<App />);
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    const user = userEvent.setup();
    for (const name of ['Plan', 'Progress', 'Board', 'Review', 'Today']) {
      await user.click(within(nav).getByRole('link', { name }));
      expect(await screen.findByRole('heading', { level: 1, name })).toBeVisible();
    }
  });
});

describe('More → Athletes', () => {
  it('lists everyone, archived too, and adds an athlete with its units', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/more');
    const { container } = render(<App />);
    expect(await screen.findByText('Ethan')).toBeVisible();
    expect(screen.getByText('(archived)')).toBeVisible();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add athlete' }));
    await user.type(screen.getByLabelText('Name'), 'Sam');
    await user.selectOptions(screen.getByLabelText('Units'), 'kg');
    await user.click(screen.getByRole('button', { name: 'Add athlete' }));
    const save = calls.find((c) => c.path === '/api/edit/save');
    expect(save?.body).toEqual({
      kind: 'athlete',
      data: { archived: false, name: 'Sam', unit: 'kg', timedRep: 'last' },
    });
    await expectNoAxeViolations(container);
  });

  it('offers System, Light and Dark appearance, saved on this device', async () => {
    stubApi(base);
    window.history.pushState({}, '', '/more');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: 'Dark' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(window.localStorage.getItem('appearance')).toBe('dark');
    await user.click(screen.getByRole('radio', { name: 'System' }));
    expect(document.documentElement).not.toHaveAttribute('data-theme');
  });
});
