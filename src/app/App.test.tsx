import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations } from '../test/axe';
import { App } from './App';

interface Reply {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

/** Answers fetch by path (query ignored); anything not listed is a 404. */
function stubFetch(routes: Record<string, Reply | Reply[]>) {
  const calls: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string, init?: RequestInit) => {
      const raw = init?.body;
      calls.push({ path, body: typeof raw === 'string' ? (JSON.parse(raw) as unknown) : null });
      const entry = routes[path.split('?')[0] ?? path];
      const reply = Array.isArray(entry) ? (entry.shift() ?? entry[0]) : entry;
      const r = reply ?? { status: 404, body: { error: 'Not found' } };
      return Promise.resolve(
        new Response(JSON.stringify(r.body), { status: r.status, headers: r.headers ?? {} }),
      );
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sign-in', () => {
  it('shows the sign-in form when there is no session, with no accessibility violations', async () => {
    stubFetch({ '/api/auth/session': { status: 401, body: { error: 'Sign in to continue.' } } });
    const { container } = render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Powerlifting' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    await expectNoAxeViolations(container);
  });

  it('keeps what was typed and says why when the password is wrong', async () => {
    stubFetch({
      '/api/auth/session': { status: 401, body: {} },
      '/api/auth/login': { status: 401, body: { error: 'Wrong username or password.' } },
    });
    render(<App />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Username'), 'coach');
    await user.type(screen.getByLabelText('Password'), 'not-the-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong username or password.');
    expect(screen.getByLabelText('Username')).toHaveValue('coach');
    expect(screen.getByLabelText('Password')).toHaveValue('not-the-password');
  });

  it('never lets the phone change what is typed, even with the password shown', async () => {
    stubFetch({ '/api/auth/session': { status: 401, body: {} } });
    render(<App />);
    const user = userEvent.setup();
    const password = await screen.findByLabelText('Password');
    await user.click(screen.getByRole('button', { name: 'Show' }));
    expect(password).toHaveAttribute('type', 'text');
    for (const input of [screen.getByLabelText('Username'), password]) {
      expect(input).toHaveAttribute('autocapitalize', 'none');
      expect(input).toHaveAttribute('autocorrect', 'off');
      expect(input).toHaveAttribute('spellcheck', 'false');
    }
  });

  it('turns a rate limit into minutes to wait', async () => {
    stubFetch({
      '/api/auth/session': { status: 401, body: {} },
      '/api/auth/login': {
        status: 429,
        body: { error: 'Too many attempts. Try again later.' },
        headers: { 'retry-after': '600' },
      },
    });
    render(<App />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Username'), 'coach');
    await user.type(screen.getByLabelText('Password'), 'x');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 10 minutes.');
  });

  it('signs in, loads the data, then signs out from More back to the form', async () => {
    const empty = { athletes: [], exercises: [], blocks: [], meets: [], notes: [], targets: [] };
    const calls = stubFetch({
      '/api/auth/session': { status: 401, body: {} },
      '/api/auth/login': { status: 200, body: { ok: true } },
      '/api/auth/logout': { status: 200, body: { ok: true } },
      '/api/data/base': { status: 200, body: empty },
      '/api/data/sessions': { status: 200, body: { records: [] } },
      '/api/data/days': { status: 200, body: { records: [] } },
    });
    render(<App />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Username'), ' coach ');
    await user.type(screen.getByLabelText('Password'), 'right password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    expect(calls.find((c) => c.path === '/api/auth/login')?.body).toEqual({
      username: 'coach',
      password: 'right password',
    });
    expect(screen.getByRole('link', { name: 'Add athletes in More' })).toBeVisible();
    await user.click(within(screen.getByRole('banner')).getByRole('link', { name: 'More' }));
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible();
  });

  it('treats a non-API answer to the session check (an HTML page) as signed out', async () => {
    stubFetch({ '/api/auth/session': { status: 200, body: '<html>' } });
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible();
  });
});
