/**
 * Progress (Lifts, Weight, Habits) and the Board against a stubbed API: what each view shows from
 * a few sessions and daily logs dated around today.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app/App';
import { formatDay } from '../lib/dates';
import { addDays } from '../lib/days';
import { expectNoAxeViolations } from '../test/axe';
import { stubApi } from '../test/stubApi';

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());
const yesterday = addDays(today, -1);
const noonUtc = (date: string) => `${date}T17:00:00.000Z`;

const athlete = (name: string, order: number) => ({
  name,
  unit: 'lb',
  timedRep: 'last',
  archived: false,
  order,
});

const base = {
  athletes: [
    { id: 'a1', data: athlete('Raymond', 0) },
    { id: 'a2', data: athlete('Koby', 1) },
  ],
  exercises: [
    {
      id: 'sq',
      data: {
        name: 'Squat',
        aliases: [],
        role: 'competition',
        lift: 'squat',
        primary: ['quads'],
        secondary: ['glutes'],
        loadType: 'barbell',
        defaultUnit: 'lb',
      },
    },
  ],
  blocks: [],
  meets: [],
  notes: [],
  targets: [
    { id: 't1', data: { athleteId: 'a1', effectiveFrom: '2026-01-01', steps: { min: 10000 } } },
  ],
};

const sessions = [
  {
    id: 's1',
    data: {
      athleteId: 'a1',
      date: yesterday,
      type: 'normal',
      createdAt: noonUtc(yesterday),
      entries: [
        {
          exerciseId: 'sq',
          sets: [
            { load: { value: 405, unit: 'lb' }, reps: 1, rpe: 10, tag: 'top', made: true },
            { load: { value: 315, unit: 'lb' }, reps: 5, rpe: 8, tag: 'back-off', made: true },
          ],
        },
      ],
    },
  },
];

const day = (athleteId: string, date: string, over: Record<string, unknown>) => ({
  id: `${athleteId}-${date}`,
  data: {
    athleteId,
    date,
    firstEntered: Object.fromEntries(Object.keys(over).map((k) => [k, noonUtc(date)])),
    ...over,
  },
});

const days = [
  day('a1', yesterday, { bodyweight: { value: 200, unit: 'lb' }, steps: 12000 }),
  day('a1', today, { bodyweight: { value: 202, unit: 'lb' }, steps: 8000 }),
  day('a2', yesterday, { bodyweight: { value: 180, unit: 'lb' } }),
];

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Progress → Lifts', () => {
  it('anchors the chart on the tested single, with the week’s estimate behind it', async () => {
    stubApi(base, sessions, days);
    window.history.pushState({}, '', '/progress');
    const { container } = render(<App />);
    const chart = await screen.findByRole('figure', { name: 'Tested maxes and estimates (lb)' });
    expect(screen.getByText(/best tested without stiff sleeves, in the gym/)).toBeVisible();
    const user = userEvent.setup();
    await user.click(within(chart).getByRole('button', { name: 'Show as a table' }));
    // 315 × 5 @ 8 is 81.1% on the chart: 388.4. The 405 single at RPE 10 is the tested one.
    expect(
      within(within(chart).getByRole('table')).getByText(/388\.4 \(tested single 405\)/),
    ).toBeVisible();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('radio', { name: 'Bench' }));
    expect(screen.getByText(/No tested single yet/)).toBeVisible();
  });
});

describe('Progress → Accessories', () => {
  it('charts an accessory’s estimated max per session and lists the best sets', async () => {
    const accessory = (name: string, loadType: string) => ({
      name,
      aliases: [],
      role: 'accessory',
      primary: ['lats'],
      secondary: [],
      loadType,
      defaultUnit: 'lb',
    });
    const withAccessories = {
      ...base,
      exercises: [
        ...base.exercises,
        { id: 'row', data: accessory('DB Row', 'dumbbell') },
        { id: 'pull', data: accessory('Pull-up', 'bodyweight') },
      ],
    };
    const lbs = (value: number) => ({ value, unit: 'lb' });
    const earlier = addDays(today, -8);
    const logged = (id: string, date: string, entries: unknown[]) => ({
      id,
      data: { athleteId: 'a1', date, type: 'normal', createdAt: noonUtc(date), entries },
    });
    stubApi(
      withAccessories,
      [
        logged('r1', earlier, [
          {
            exerciseId: 'row',
            sets: [{ load: lbs(110), reps: 9, tag: 'working', made: true }],
          },
          {
            exerciseId: 'pull',
            sets: [{ load: lbs(25), reps: 6, tag: 'working', made: true }],
          },
        ]),
        logged('r2', yesterday, [
          {
            exerciseId: 'row',
            sets: [
              { load: lbs(115), reps: 6, tag: 'working', made: true },
              { load: lbs(115), reps: 6, tag: 'working', made: true },
            ],
          },
        ]),
      ],
      days,
    );
    window.history.pushState({}, '', '/progress?view=accessories');
    const { container } = render(<App />);
    // DB Row was trained last, so it comes first: 115 × 1.2 = 138 against 110 × 1.3 = 143.
    expect(
      await screen.findByRole('figure', { name: 'DB Row: estimated max (lb, per hand)' }),
    ).toBeVisible();
    expect(screen.getByText(/estimated max, per hand on .*, −5 since/)).toBeVisible();
    const list = screen.getByRole('list', { name: 'Sessions' });
    expect(within(list).getByText('Best set 115 × 6, 2 sets')).toBeVisible();
    expect(within(list).getByText('143 lb')).toBeVisible();
    await expectNoAxeViolations(container);

    const user = userEvent.setup();
    await user.selectOptions(screen.getByRole('combobox', { name: /Exercise/ }), 'pull');
    expect(screen.getByText(/Bodyweight work has no estimated max/)).toBeVisible();
    expect(screen.getByText('Best set +25 × 6, 1 set')).toBeVisible();
    expect(screen.queryByRole('figure')).toBeNull();
  });
});

describe('Progress → Lifts speed', () => {
  it('says whether singles got faster at the same weight, and reads a point on demand', async () => {
    const timed = (id: string, date: string, sets: [number, number, number][]) => ({
      id,
      data: {
        athleteId: 'a1',
        date,
        type: 'normal',
        createdAt: noonUtc(date),
        entries: [
          {
            exerciseId: 'sq',
            sets: sets.map(([load, reps, repTime]) => ({
              load: { value: load, unit: 'lb' },
              reps,
              repTime,
              tag: 'working',
              made: true,
            })),
          },
        ],
      },
    });
    // Made-up numbers: earlier singles at 200–240, recent ones at 220–250; 220 is in both.
    const timedSessions = [
      timed('e1', addDays(today, -120), [
        [200, 1, 1.0],
        [220, 2, 1.2],
      ]),
      timed('e2', addDays(today, -110), [
        [220, 1, 1.1],
        [220, 2, 1.25],
      ]),
      timed('e3', addDays(today, -100), [[240, 1, 1.2]]),
      timed('r1', addDays(today, -20), [[220, 1, 1.0]]),
      timed('r2', addDays(today, -10), [[230, 1, 1.05]]),
      timed('r3', addDays(today, -3), [[250, 1, 1.15]]),
    ];
    stubApi(base, timedSessions, days);
    window.history.pushState({}, '', '/progress');
    const { container } = render(<App />);
    expect(
      await screen.findByText('0.10 s faster than before at 220 lb: 1.00 s now, 1.10 s earlier.'),
    ).toBeVisible();
    // 220 × 2 was timed on two days: it can be followed over time.
    expect(screen.getByRole('option', { name: '220 lb × 2 (2 days)' })).toBeInTheDocument();
    const chart = screen.getByRole('img', { name: /^Singles: the last 8 weeks against earlier/ });
    chart.focus();
    const user = userEvent.setup();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByText(/Last 8 weeks: 250 lb, 1\.15 s/)).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });
});

describe('Progress → Training', () => {
  it('maps sets per muscle by week and what got logged', async () => {
    stubApi(base, sessions, days);
    window.history.pushState({}, '', '/progress?view=training');
    const { container } = render(<App />);
    const heat = await screen.findByRole('table', { name: /per muscle/ });
    expect(within(heat).getByRole('row', { name: /Quads/ })).toHaveTextContent('2');
    expect(within(heat).getByRole('row', { name: /Glutes/ })).toHaveTextContent('1');
    expect(screen.getByRole('table', { name: /RPE and rep time/ })).toBeVisible();
    await expectNoAxeViolations(container);
  });
});

describe('Progress → Weight', () => {
  it('shows everyone, keeps colours when someone is hidden, and switches to % change', async () => {
    stubApi(base, [], days);
    window.history.pushState({}, '', '/progress?view=weight');
    const { container } = render(<App />);
    const chart = await screen.findByRole('figure', { name: 'Bodyweight (lb)' });
    expect(within(chart).getAllByText('Koby').length).toBeGreaterThan(0);
    await expectNoAxeViolations(container);
    const user = userEvent.setup();
    await user.click(
      within(screen.getByRole('group', { name: 'People shown' })).getByRole('button', {
        name: 'Koby',
      }),
    );
    expect(
      within(screen.getByRole('group', { name: 'People shown' })).getByRole('button', {
        name: 'Koby',
      }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(within(chart).queryByText('Koby')).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Each day' }));
    await user.click(screen.getByRole('radio', { name: '% change' }));
    const pct = screen.getByRole('figure', { name: /% change/ });
    await user.click(within(pct).getByRole('button', { name: 'Show as a table' }));
    expect(within(pct).getByRole('row', { name: /\+1\.0%/ })).toBeVisible();
  });
});

describe('Progress → Habits', () => {
  it('marks a hit and a miss for one habit, and counts hits for all', async () => {
    stubApi(base, sessions, days);
    window.history.pushState({}, '', '/progress?view=habits');
    const { container } = render(<App />);
    const week = await screen.findByRole('table', { name: /Habits for everyone/ });
    // Steps is the only target: 8,000 today misses it.
    expect(within(week).getByRole('row', { name: /Raymond/ })).toHaveTextContent('0/1');
    expect(screen.getByText(`${formatDay(today)}: 0 of 1 hit`)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Habit'), 'steps');
    expect(screen.getByText(`${formatDay(today)}: missed`)).toBeInTheDocument();
    if (yesterday.slice(0, 7) === today.slice(0, 7)) {
      expect(screen.getByText(`${formatDay(yesterday)}: hit`)).toBeInTheDocument();
    }
    await expectNoAxeViolations(container);
  });
});

describe('Board', () => {
  it('ranks logging points with a breakdown, and switches to healthy habits', async () => {
    stubApi(base, sessions, days);
    window.history.pushState({}, '', '/board?period=all');
    const { container } = render(<App />);
    const list = await screen.findByRole('list', { name: 'Logging standings' });
    const items = within(list).getAllByRole('listitem');
    // Raymond: bodyweight and steps both days (4) + session (2) + RPE on every set (1) = 7.
    expect(items[0]).toHaveTextContent(/Raymond.*7\s*pts/);
    expect(items[1]).toHaveTextContent(/Koby.*1\s*pts/);
    expect(within(list).getAllByText('Sessions')).toHaveLength(1);
    await expectNoAxeViolations(container);
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'Healthy habits' }));
    const healthy = screen.getByRole('list', { name: 'Healthy habits standings' });
    expect(within(healthy).getAllByRole('listitem')[0]).toHaveTextContent(/Raymond.*1\s*pts/);
  });
});
