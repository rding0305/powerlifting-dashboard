/**
 * Signed-in screens against a stubbed API: the name tabs, the bottom tabs and More → Athletes.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app/App';
import { expectNoAxeViolations } from '../test/axe';
import { formatDay } from '../lib/dates';
import { addDays, weekStart } from '../lib/days';
import { stubApi } from '../test/stubApi';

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

describe('Today and Log', () => {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const lb = (value: number) => ({ value, unit: 'lb' });
  const withPlan = {
    ...base,
    exercises: [
      {
        id: 'sq',
        data: {
          name: 'Squat',
          aliases: [],
          role: 'competition',
          lift: 'squat',
          primary: ['quads'],
          secondary: [],
          loadType: 'barbell',
          defaultUnit: 'lb',
        },
      },
    ],
    blocks: [
      {
        id: 'b1',
        data: {
          athleteId: 'a1',
          name: 'Mesocycle 5',
          type: 'strength',
          startDate: today,
          weeks: 1,
          daysPerWeek: 1,
          status: 'active',
          days: [
            {
              week: 1,
              day: 1,
              date: today,
              items: [
                {
                  id: 'rx1',
                  exerciseId: 'sq',
                  sets: 2,
                  reps: { kind: 'fixed', n: 3 },
                  load: { kind: 'weight', weight: lb(275) },
                  tag: 'working',
                },
              ],
            },
          ],
        },
      },
    ],
  };

  it('shows the planned day with last time, then logs a set and saves only done sets', async () => {
    const calls = stubApi(withPlan);
    const { container } = render(<App />);
    expect(await screen.findByRole('heading', { name: 'Mesocycle 5, week 1 day 1' })).toBeVisible();
    expect(screen.getByText('2 × 3 @ 275 lb')).toBeVisible();
    expect(screen.getByText('No earlier sets')).toBeVisible();
    await expectNoAxeViolations(container);

    const user = userEvent.setup();
    await user.click(screen.getByRole('link', { name: 'Start session' }));
    expect(await screen.findByLabelText('Load (lb)')).toHaveValue('275');
    // The plate strip for 275 lb: 45, 45, 25 per side.
    expect(screen.getByRole('img', { name: 'Per side: 45, 45, 25' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Add 5 lb' }));
    expect(screen.getByLabelText('Load (lb)')).toHaveValue('280');
    await user.type(screen.getByLabelText('Rep time (s)'), '1.1');
    await user.click(screen.getByRole('button', { name: 'Set 1 done' }));

    // The draft is kept on this phone until it is saved.
    const keys = Object.keys(window.localStorage).filter((k) => k.startsWith('draft:'));
    expect(keys).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Finish session' }));
    const save = calls.findLast((c) => c.path === '/api/edit/save');
    expect(save?.body).toMatchObject({
      kind: 'session',
      data: {
        athleteId: 'a1',
        date: today,
        planned: { blockId: 'b1', week: 1, day: 1 },
        entries: [
          {
            exerciseId: 'sq',
            prescriptionId: 'rx1',
            sets: [{ load: lb(280), reps: 3, tag: 'working', made: true, repTime: 1.1 }],
          },
        ],
      },
    });
    expect(Object.keys(window.localStorage).filter((k) => k.startsWith('draft:'))).toHaveLength(0);
    // Back on Today, the day shows as logged with its sets, not "Start session" again.
    expect(await screen.findByRole('link', { name: 'Edit this session' })).toBeVisible();
    expect(screen.getByText('1 × 3 @ 280 · 1.1s')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Start session' })).toBeNull();
  });

  it('rates how a main lift felt with one tap once a set is done, and saves it', async () => {
    const calls = stubApi(withPlan);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    const { container } = render(<App />);
    const user = userEvent.setup();
    const done = await screen.findByRole('button', { name: 'Set 1 done' });
    expect(screen.queryByRole('radiogroup', { name: 'How it felt' })).toBeNull();
    await user.click(done);
    const felt = await screen.findByRole('radiogroup', { name: 'How it felt' });
    await user.click(within(felt).getByRole('radio', { name: 'Grooved' }));
    expect(within(felt).getByRole('radio', { name: 'Grooved' })).toBeChecked();
    // Tapping the chosen one again clears it; then another choice.
    await user.click(within(felt).getByRole('radio', { name: 'Grooved' }));
    expect(within(felt).getByRole('radio', { name: 'Grooved' })).not.toBeChecked();
    await user.click(within(felt).getByRole('radio', { name: 'Off' }));
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole('button', { name: 'Finish session' }));
    const save = calls.findLast((c) => c.path === '/api/edit/save');
    expect(save?.body).toMatchObject({
      kind: 'session',
      data: { entries: [{ exerciseId: 'sq', groove: 'off', sets: [{ reps: 3 }] }] },
    });
  });

  it('saves each set as it is marked done, so leaving without Finish loses nothing', async () => {
    const calls = stubApi(withPlan);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Set 1 done' }));
    expect(await screen.findByText('Saved')).toBeVisible();
    const saves = () => calls.filter((c) => c.path === '/api/edit/save');
    expect(saves()).toHaveLength(1);
    expect(saves()[0]?.body).toMatchObject({
      kind: 'session',
      data: { entries: [{ prescriptionId: 'rx1', sets: [{ load: lb(275), reps: 3 }] }] },
    });
    // From here on it's deleted, not just left, and only after asking.
    await user.click(screen.getByRole('button', { name: 'Delete session' }));
    expect(screen.getByText('Delete this session and every set in it for good?')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Keep it' }));

    // Leave for Today without pressing Finish: the day is logged.
    await user.click(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Today' }),
    );
    expect(await screen.findByText('1 × 3 @ 275')).toBeVisible();

    // Coming back finds the set not done yet, and the next save updates the same session.
    await user.click(screen.getByRole('link', { name: 'Edit this session' }));
    await user.click(await screen.findByRole('button', { name: 'Set 2 done' }));
    await waitFor(() => {
      expect(saves()).toHaveLength(2);
    });
    expect(saves()[1]?.body).toMatchObject({
      id: 'new-id',
      data: { entries: [{ sets: [{ reps: 3 }, { reps: 3 }] }] },
    });
  });

  it('puts the workout bodyweight and cardio in the daily log, cardio as the walk', async () => {
    const calls = stubApi(withPlan);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    const user = userEvent.setup();
    const bw = await screen.findByLabelText('Bodyweight (lb)');
    expect(bw).toHaveAccessibleDescription(
      'These also go in the daily log, cardio as the incline walk.',
    );
    await user.type(bw, '215.4');
    await user.type(screen.getByLabelText('Cardio (minutes)'), '30');
    await user.click(screen.getByRole('button', { name: 'Set 1 done' }));
    await waitFor(() => {
      expect(calls.findLast((c) => c.path === '/api/edit/day')?.body).toEqual({
        athleteId: 'a1',
        date: today,
        values: { bodyweight: lb(215.4), inclineWalk: { done: true, minutes: 30 } },
      });
    });
  });

  it('shows the usual rep time for a single and the RPE its time usually gets', async () => {
    // Five earlier weeks: a 250 and a 275 single and a rated triple each, slower when heavier.
    const jitter = [0, 0.02, -0.02, 0, 0];
    const earlier = jitter.map((j, k) => ({
      id: `past${String(k)}`,
      data: {
        athleteId: 'a1',
        date: addDays(today, -7 * (k + 1)),
        type: 'normal',
        entries: [
          {
            exerciseId: 'sq',
            sets: [
              { load: lb(250), reps: 1, rpe: 6, repTime: 1 + j, tag: 'top', made: true },
              { load: lb(275), reps: 1, rpe: 8, repTime: 1.25 + j, tag: 'top', made: true },
              { load: lb(240), reps: 3, rpe: 7, repTime: 1.1 + j, tag: 'back-off', made: true },
            ],
          },
        ],
        createdAt: `${addDays(today, -7 * (k + 1))}T15:00:00.000Z`,
      },
    }));
    stubApi(withPlan, earlier);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    const { container } = render(<App />);
    const user = userEvent.setup();
    const reps = await screen.findByLabelText('Reps');
    // A triple has no single's time to expect.
    expect(screen.queryByText(/Usual for a single here/)).toBeNull();
    await user.clear(reps);
    await user.type(reps, '1');
    expect(
      screen.getByText(/Usual for a single here: about 1\.2\d s \(1\.\d+ to 1\.\d+\)\./),
    ).toBeVisible();
    expect(screen.queryByText(/Today’s singles point to/)).toBeNull();

    const time = screen.getByLabelText('Rep time (s)');
    await user.type(time, '1.25');
    expect(
      screen.getByText('You’ve usually rated this rep time RPE 8 (7.5 to 8.5).'),
    ).toBeVisible();
    expect(time).toHaveAccessibleDescription(/Usual for a single here.*RPE 8/);
    await expectNoAxeViolations(container);

    // The next single is expected from today's one too.
    await user.click(screen.getByRole('button', { name: 'Set 1 done' }));
    const next = await screen.findByLabelText('Reps');
    await user.clear(next);
    await user.type(next, '1');
    expect(screen.getByText(/Today’s singles point to about 1\.2\d s\./)).toBeVisible();
  });

  it('takes the failed rep off when a set is ticked missed, and saves the reps done', async () => {
    const calls = stubApi(withPlan);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    const { container } = render(<App />);
    const user = userEvent.setup();
    const missed = await screen.findByLabelText('Missed');
    expect(screen.getByLabelText('Reps')).toHaveValue('3');

    await user.click(missed);
    expect(screen.getByLabelText('Reps')).toHaveValue('2');
    expect(missed).toHaveAccessibleDescription('Reps are the ones you got before the miss.');
    await expectNoAxeViolations(container);
    // Unticking puts the rep back.
    await user.click(missed);
    expect(screen.getByLabelText('Reps')).toHaveValue('3');
    expect(screen.queryByText('Reps are the ones you got before the miss.')).toBeNull();

    await user.click(missed);
    await user.click(screen.getByRole('button', { name: 'Set 1 done' }));
    await waitFor(() => {
      expect(calls.findLast((c) => c.path === '/api/edit/save')?.body).toMatchObject({
        data: { entries: [{ sets: [{ load: lb(275), reps: 2, made: false }] }] },
      });
    });
    await user.click(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Today' }),
    );
    expect(await screen.findByText('1 × 2 @ 275 + a missed rep')).toBeVisible();
  });

  it('removes the last set or a whole exercise, and undoes both with the logged sets kept', async () => {
    const calls = stubApi(withPlan);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    const { container } = render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Set 1 done' }));
    await user.click(screen.getByRole('button', { name: 'Set 2 done' }));

    // One set too many: only that set goes, and it comes back as it was.
    await user.click(screen.getByRole('button', { name: 'Remove last set' }));
    expect(screen.getByText('Set 2 removed')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit set 1' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit set 2' })).toBeNull();
    // An exercise keeps at least one set.
    expect(screen.queryByRole('button', { name: 'Remove last set' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Undo removing Set 2' }));
    expect(screen.getByRole('button', { name: 'Edit set 2' })).toBeVisible();

    // A whole exercise with logged sets asks first.
    await user.click(screen.getByRole('button', { name: 'Remove exercise Squat' }));
    expect(screen.getByText('Remove Squat and its 2 logged sets?')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.getByRole('heading', { name: 'Squat' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Remove exercise Squat' }));
    await user.click(screen.getByRole('button', { name: 'Remove all of it' }));
    expect(screen.queryByRole('heading', { name: 'Squat' })).toBeNull();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('button', { name: 'Undo removing Squat' }));
    expect(screen.getByRole('button', { name: 'Edit set 2' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Finish session' }));
    await waitFor(() => {
      expect(calls.findLast((c) => c.path === '/api/edit/save')?.body).toMatchObject({
        data: { entries: [{ prescriptionId: 'rx1', sets: [{ reps: 3 }, { reps: 3 }] }] },
      });
    });
  });

  it('keeps a removed planned exercise off the session after it is saved and reopened', async () => {
    const block = withPlan.blocks[0];
    const day = block?.data.days[0];
    if (!block || !day) throw new Error('test setup: missing plan');
    const backOff = {
      ...day.items[0],
      id: 'rx2',
      load: { kind: 'weight' as const, weight: lb(240) },
    };
    const twoLines = {
      ...withPlan,
      blocks: [
        { ...block, data: { ...block.data, days: [{ ...day, items: [...day.items, backOff] }] } },
      ],
    };
    const calls = stubApi(twoLines);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    const user = userEvent.setup();
    const [firstDone] = await screen.findAllByRole('button', { name: 'Set 1 done' });
    if (!firstDone) throw new Error('test setup: no set to mark done');
    await user.click(firstDone);
    expect(await screen.findByText('Saved')).toBeVisible();
    // The back-offs aren't happening today: nothing logged, so no question first.
    const backOffs = screen.getAllByRole('button', { name: 'Remove exercise Squat' })[1];
    if (!backOffs) throw new Error('test setup: no second squat');
    await user.click(backOffs);
    expect(screen.getAllByRole('heading', { name: 'Squat' })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Finish session' }));
    await waitFor(() => {
      expect(calls.findLast((c) => c.path === '/api/edit/save')?.body).toMatchObject({
        data: { entries: [{ prescriptionId: 'rx1' }], removed: ['rx2'] },
      });
    });

    // Reopened from the server's copy (Finish cleared the phone's): still gone.
    await user.click(await screen.findByRole('link', { name: 'Edit this session' }));
    expect(await screen.findByRole('button', { name: 'Finish session' })).toBeVisible();
    expect(screen.getAllByRole('heading', { name: 'Squat' })).toHaveLength(1);
  });

  it('saves the session and shows the other athlete when their name is tapped while logging', async () => {
    const calls = stubApi(withPlan);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Set 1 done' }));
    expect(await screen.findByText('Saved')).toBeVisible();
    // A change still waiting for the typing pause.
    await user.type(screen.getByLabelText('Rep time (s)'), '1.2');

    const tabs = screen.getByRole('group', { name: 'Athlete' });
    await user.click(within(tabs).getByRole('button', { name: 'Koby' }));
    // Koby's Today, not Raymond's session.
    await waitFor(() => {
      expect(window.location.pathname).toBe('/today');
    });
    expect(screen.queryByRole('button', { name: 'Finish session' })).toBeNull();
    const saves = () => calls.filter((c) => c.path === '/api/edit/save');
    await waitFor(() => {
      expect(saves()).toHaveLength(2);
    });
    expect(saves()[1]?.body).toMatchObject({
      id: 'new-id',
      data: { athleteId: 'a1', entries: [{ sets: [{ reps: 3 }] }] },
    });

    // Back on Raymond, the session picks up where it was left.
    await user.click(within(tabs).getByRole('button', { name: 'Raymond' }));
    await user.click(await screen.findByRole('link', { name: 'Edit this session' }));
    expect(await screen.findByLabelText('Rep time (s)')).toHaveValue('1.2');
  });

  it('leaves an unplanned session for the other athlete too, saving it on the way', async () => {
    const calls = stubApi(withPlan);
    window.history.pushState({}, '', `/log?date=${today}`);
    render(<App />);
    const user = userEvent.setup();
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Add an exercise' }),
      'Squat',
    );
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.type(screen.getByLabelText('Load (lb)'), '135');
    await user.type(screen.getByLabelText('Reps'), '5');
    await user.click(screen.getByRole('button', { name: 'Set 1 done' }));
    expect(await screen.findByText('Saved')).toBeVisible();

    await user.click(
      within(screen.getByRole('group', { name: 'Athlete' })).getByRole('button', { name: 'Koby' }),
    );
    await waitFor(() => {
      expect(window.location.pathname).toBe('/today');
    });
    const saves = calls.filter((c) => c.path === '/api/edit/save');
    expect(
      saves.every((c) => (c.body as { data: { athleteId: string } }).data.athleteId === 'a1'),
    ).toBe(true);
  });

  it('moves exercises up and down in a session, and keeps the order on coming back', async () => {
    const calls = stubApi({
      ...withPlan,
      exercises: [
        ...withPlan.exercises,
        {
          id: 'lat',
          data: {
            name: 'Lateral Raise',
            aliases: [],
            role: 'accessory',
            primary: ['side-delts'],
            secondary: [],
            loadType: 'dumbbell',
            defaultUnit: 'lb',
          },
        },
      ],
    });
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    const user = userEvent.setup();
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Add an exercise' }),
      'Lateral Raise',
    );
    await user.click(screen.getByRole('button', { name: 'Add' }));
    const order = () =>
      screen
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent)
        .filter((t) => t === 'Squat' || t === 'Lateral Raise');
    expect(order()).toEqual(['Squat', 'Lateral Raise']);
    // The first can't go up, the last can't go down.
    expect(screen.queryByRole('button', { name: 'Move Squat up' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move Lateral Raise down' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Move Lateral Raise up' }));
    expect(order()).toEqual(['Lateral Raise', 'Squat']);

    // The squat's first set, now the second card.
    const done = screen.getAllByRole('button', { name: 'Set 1 done' })[1];
    if (!done) throw new Error('no squat set');
    await user.click(done);
    await waitFor(() => {
      expect(calls.some((c) => c.path === '/api/edit/save')).toBe(true);
    });
    await user.click(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Today' }),
    );
    await user.click(await screen.findByRole('link', { name: 'Edit this session' }));
    await screen.findByRole('button', { name: 'Move Squat up' });
    expect(order()).toEqual(['Lateral Raise', 'Squat']);
  });

  it('keeps a planned day open on its own athlete when it was opened from another tab', async () => {
    stubApi(withPlan);
    window.localStorage.setItem('athlete', 'a2');
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Set 1 done' })).toBeVisible();
    expect(window.location.pathname).toBe('/log');
  });

  it('starts a new unplanned session after leaving one without Finish', async () => {
    const calls = stubApi(withPlan);
    window.history.pushState({}, '', `/log?date=${today}`);
    render(<App />);
    const user = userEvent.setup();
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Add an exercise' }),
      'Squat',
    );
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.type(screen.getByLabelText('Load (lb)'), '135');
    await user.type(screen.getByLabelText('Reps'), '5');
    await user.click(screen.getByRole('button', { name: 'Set 1 done' }));
    expect(await screen.findByText('Saved')).toBeVisible();
    // Kept under the saved session's own key, not the one a new unplanned session opens.
    expect(window.localStorage.getItem(`draft:a1:${today}:new-id`)).not.toBeNull();
    expect(window.localStorage.getItem(`draft:a1:${today}:unplanned`)).toBeNull();

    await user.click(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Today' }),
    );
    await user.click(await screen.findByRole('link', { name: 'Log an unplanned session' }));
    expect(await screen.findByRole('heading', { name: 'Unplanned session' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Squat' })).toBeNull();
    expect(calls.filter((c) => c.path === '/api/edit/save')).toHaveLength(1);
  });

  it('counts an anchor single on its own plan line toward the next line’s single', async () => {
    const jitter = [0, 0.02, -0.02, 0, 0];
    const earlier = jitter.map((j, k) => ({
      id: `past${String(k)}`,
      data: {
        athleteId: 'a1',
        date: addDays(today, -7 * (k + 1)),
        type: 'normal',
        entries: [
          {
            exerciseId: 'sq',
            sets: [
              { load: lb(250), reps: 1, repTime: 1 + j, tag: 'top', made: true },
              { load: lb(275), reps: 1, repTime: 1.25 + j, tag: 'top', made: true },
            ],
          },
        ],
        createdAt: `${addDays(today, -7 * (k + 1))}T15:00:00.000Z`,
      },
    }));
    // The anchor at 250 as a last warm-up, then a work-up single with no planned weight.
    const anchored = structuredClone(withPlan);
    const day = anchored.blocks[0]?.data.days[0];
    const single = { exerciseId: 'sq', sets: 1, reps: { kind: 'fixed', n: 1 } };
    if (day)
      Object.assign(day, {
        items: [
          {
            ...single,
            id: 'anchor',
            load: { kind: 'weight', weight: lb(250) },
            tag: 'last-warm-up',
          },
          { ...single, id: 'top', load: { kind: 'open' }, rpe: { min: 8, max: 8 }, tag: 'top' },
        ],
      });
    stubApi(anchored, earlier);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    const user = userEvent.setup();
    // The anchor ran 0.1 s slower than usual today.
    const [time] = await screen.findAllByLabelText('Rep time (s)');
    const [done] = screen.getAllByRole('button', { name: 'Set 1 done' });
    if (!time || !done) throw new Error('The anchor has no set to log.');
    await user.type(time, '1.1');
    await user.click(done);
    // The work-up single has no time to expect until a weight is typed.
    expect(screen.queryByText(/Today’s singles point to/)).toBeNull();
    await user.type(screen.getByLabelText(/^Load/), '275');
    expect(screen.getByText(/Today’s singles point to about 1\.(3[5-9]|4\d) s\./)).toBeVisible();
  });

  it('tells the athlete what a step up counts from, and fills in the same weight', async () => {
    const stepped = structuredClone(withPlan);
    const day = stepped.blocks[0]?.data.days[0];
    const machine = (id: string, name: string) => ({
      id,
      data: {
        ...stepped.exercises[0]?.data,
        name,
        role: 'accessory',
        lift: undefined,
        loadType: 'machine',
      },
    });
    Object.assign(stepped, {
      exercises: [machine('pd', 'Lat Pulldown'), machine('lc', 'Leg Curl')],
    });
    const line = (exerciseId: string, steps: number) => ({
      id: `rx-${exerciseId}`,
      exerciseId,
      sets: 1,
      reps: { kind: 'fixed', n: 10 },
      load: { kind: 'step', steps },
      tag: 'working',
    });
    if (day) Object.assign(day, { items: [line('pd', 1), line('lc', 0)] });
    const past = (exerciseId: string) => ({
      exerciseId,
      sets: [
        { load: lb(60), reps: 10, tag: 'warm-up', made: true },
        { load: lb(35), reps: 10, tag: 'working', made: true },
        { load: lb(40), reps: 8, tag: 'working', made: true },
      ],
    });
    const before = addDays(today, -7);
    stubApi(stepped, [
      {
        id: 'past',
        data: {
          athleteId: 'a1',
          date: before,
          type: 'normal',
          entries: [past('pd'), past('lc')],
          createdAt: `${before}T15:00:00.000Z`,
        },
      },
    ]);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    const { container } = render(<App />);
    expect(await screen.findByText('1 × 10 @ 1 step up')).toBeVisible();
    expect(
      screen.getByText('Move the pin one step heavier than 40 lb, then type what the stack shows.'),
    ).toBeVisible();
    expect(screen.getByText('Last time’s heaviest set was 40 lb.')).toBeVisible();
    // The step up waits for the stack's number; the same weight is already there.
    expect(screen.getAllByLabelText(/^Load/).map((x) => (x as HTMLInputElement).value)).toEqual([
      '',
      '40',
    ]);
    await expectNoAxeViolations(container);
  });

  it('shows the plan’s note on each exercise while logging', async () => {
    const noted = structuredClone(withPlan);
    const item = noted.blocks[0]?.data.days[0]?.items[0];
    if (item) Object.assign(item, { note: 'Pause each rep 1 s' });
    stubApi(noted);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    expect(await screen.findByText('Pause each rep 1 s')).toBeVisible();
  });

  it('keeps sets on the phone with no signal, and saves them when it’s back', async () => {
    const calls = stubApi(withPlan);
    const served = globalThis.fetch;
    let offline = true;
    vi.stubGlobal('fetch', (path: string, init?: RequestInit) =>
      offline && path.startsWith('/api/edit/save')
        ? Promise.reject(new TypeError('Load failed'))
        : served(path, init),
    );
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Set 1 done' }));
    expect(await screen.findByText(/^Not saved yet: no connection/)).toBeVisible();
    const kept = Object.keys(window.localStorage).find((k) => k.startsWith('draft:'));
    expect(JSON.parse(window.localStorage.getItem(kept ?? '') ?? '{}')).toMatchObject({
      unsaved: true,
    });

    offline = false;
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(await screen.findByText('Saved')).toBeVisible();
    expect(calls.filter((c) => c.path === '/api/edit/save')).toHaveLength(1);
  });

  it('saves a session left unsaved on the phone when the app opens', async () => {
    const calls = stubApi(withPlan);
    // As an older version kept it: never saved, no marker.
    const left = {
      athleteId: 'a1',
      date: today,
      planned: { blockId: 'b1', week: 1, day: 1 },
      type: 'normal',
      entries: [
        {
          key: 'e1',
          exerciseId: 'sq',
          prescriptionId: 'rx1',
          sets: [
            {
              load: 285,
              unit: 'lb',
              reps: 3,
              rpe: 8,
              repTime: null,
              tag: 'working',
              made: true,
              done: true,
            },
          ],
          note: '',
        },
      ],
      notes: '',
      bodyweight: null,
      pain: null,
      cardioMinutes: null,
    };
    const key = `draft:a1:${today}:b1-1-1`;
    window.localStorage.setItem(key, JSON.stringify(left));
    render(<App />);
    expect(await screen.findByText(/^1 × 3 @ 285/)).toBeVisible();
    expect(calls.filter((c) => c.path === '/api/edit/save')).toHaveLength(1);
    expect(calls.find((c) => c.path === '/api/edit/save')?.body).toMatchObject({
      kind: 'session',
      data: { planned: { blockId: 'b1', week: 1, day: 1 }, entries: [{ prescriptionId: 'rx1' }] },
    });
    // Marked saved, so the next opening leaves it alone.
    expect(JSON.parse(window.localStorage.getItem(key) ?? '{}')).toMatchObject({
      sessionId: 'new-id',
      unsaved: false,
    });
  });

  it('switches a set between lb and kg as it is entered, keeping the number', async () => {
    const calls = stubApi(withPlan);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    const user = userEvent.setup();
    const units = await screen.findByRole('radiogroup', { name: 'Unit for set 1' });
    expect(within(units).getByRole('radio', { name: 'lb' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await user.click(within(units).getByRole('radio', { name: 'kg' }));
    expect(screen.getByLabelText('Load (kg)')).toHaveValue('275');
    expect(within(units).getByRole('radio', { name: 'kg' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    // The steps follow the unit.
    await user.click(screen.getByRole('button', { name: 'Add 2.5 kg' }));
    await user.click(screen.getByRole('button', { name: 'Set 1 done' }));
    // The planned set after it follows the switch, and can go back.
    expect(screen.getByLabelText('Load (kg)')).toHaveValue('275');
    const next = screen.getByRole('radiogroup', { name: 'Unit for set 2' });
    await user.click(within(next).getByRole('radio', { name: 'lb' }));
    expect(screen.getByLabelText('Load (lb)')).toHaveValue('275');
    await user.click(screen.getByRole('button', { name: 'Set 2 done' }));
    expect(screen.getByText(/1\. 277\.5 kg × 3/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Finish session' }));
    expect(calls.findLast((c) => c.path === '/api/edit/save')?.body).toMatchObject({
      data: {
        entries: [
          {
            sets: [
              { load: { value: 277.5, unit: 'kg' }, reps: 3 },
              { load: lb(275), reps: 3 },
            ],
          },
        ],
      },
    });
    // Today shows each set as entered.
    expect(await screen.findByText('1 × 3 @ 277.5 kg')).toBeVisible();
    expect(screen.getByText('1 × 3 @ 275')).toBeVisible();
  });

  it('shows a saved day as logged even when reloading after the save fails (weak signal)', async () => {
    stubApi(withPlan);
    const served = globalThis.fetch;
    let saved = false;
    vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
      if (path.startsWith('/api/edit/save')) saved = true;
      else if (saved && path.startsWith('/api/data/')) {
        return Promise.reject(new TypeError('Load failed'));
      }
      return served(path, init);
    });
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Rep time (s)'), '1.2');
    await user.click(screen.getByRole('button', { name: 'Set 1 done' }));
    await user.click(screen.getByRole('button', { name: 'Finish session' }));
    expect(await screen.findByRole('link', { name: 'Edit this session' })).toBeVisible();
    expect(screen.getByText('1 × 3 @ 275 · 1.2s')).toBeVisible();
  });

  it('editing a session saved partway brings back the planned exercises not logged yet', async () => {
    stubApi(withPlan, [
      {
        id: 's1',
        data: {
          athleteId: 'a1',
          date: today,
          planned: { blockId: 'b1', week: 1, day: 1 },
          type: 'normal',
          entries: [],
          cardioMinutes: 20,
          createdAt: `${today}T15:00:00.000Z`,
        },
      },
    ]);
    window.history.pushState({}, '', '/log?session=s1');
    render(<App />);
    expect(await screen.findByLabelText('Load (lb)')).toHaveValue('275');
    expect(screen.getByRole('button', { name: 'Set 1 done' })).toBeVisible();
  });

  it('refuses to save with nothing done, and says why', async () => {
    stubApi(withPlan);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Finish session' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Mark at least one set done');
  });

  it('shows a weighted set done without a weight as "no weight", and names it when refusing', async () => {
    stubApi(withPlan);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    render(<App />);
    const user = userEvent.setup();
    await user.clear(await screen.findByLabelText('Load (lb)'));
    await user.click(screen.getByRole('button', { name: 'Set 1 done' }));
    expect(screen.getByText(/^1\. no weight × 3/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Finish session' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Squat, set 1 has no weight. Tap Edit on it and type the weight.',
    );
  });

  it('moves between days with the arrows and the week strip, and the daily log follows', async () => {
    stubApi(withPlan);
    const { container } = render(<App />);
    expect(await screen.findByRole('heading', { name: 'Mesocycle 5, week 1 day 1' })).toBeVisible();
    const week = screen.getByRole('group', { name: 'This week' });
    const days = within(week).getAllByRole('button');
    expect(days).toHaveLength(7);
    expect(within(week).getByRole('button', { name: /planned, today$/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectNoAxeViolations(container);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(screen.getByText('No session planned on this day.')).toBeVisible();
    expect(screen.getByText(/^Filling in/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Next day' }));
    await user.click(screen.getByRole('button', { name: 'Next day' }));
    expect(screen.getByText('Tomorrow', { exact: false })).toBeVisible();
    expect(screen.getByText(/opens on the day/)).toBeVisible();
    expect(screen.queryByLabelText('Bodyweight (lb)')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to today' }));
    expect(screen.getByRole('heading', { name: 'Mesocycle 5, week 1 day 1' })).toBeVisible();
  });

  it('skips the day with a reason and a note, then undoes the skip', async () => {
    const calls = stubApi(withPlan);
    const { container } = render(<App />);
    expect(await screen.findByRole('heading', { name: 'Mesocycle 5, week 1 day 1' })).toBeVisible();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Skip this day' }));
    const form = screen.getByRole('form', { name: 'Skip this day' });
    await user.click(within(form).getByRole('radio', { name: 'Pain or injury' }));
    expect(within(form).getByText(/worth seeing a physio or doctor/)).toBeVisible();
    await user.type(within(form).getByLabelText('Note (optional)'), '  Tweaked my back  ');
    await expectNoAxeViolations(container);
    await user.click(within(form).getByRole('button', { name: 'Skip day' }));

    expect(await screen.findByText('Skipped: Pain or injury. Tweaked my back')).toBeVisible();
    const save = calls.filter((c) => c.path === '/api/edit/save').at(-1)?.body as {
      kind: string;
      id: string;
      data: { days: { skipped?: unknown; items: unknown[] }[] };
    };
    expect(save).toMatchObject({ kind: 'block', id: 'b1' });
    expect(save.data.days[0]?.skipped).toEqual({ reason: 'pain', note: 'Tweaked my back' });
    expect(save.data.days[0]?.items).toHaveLength(1);
    const week = screen.getByRole('group', { name: 'This week' });
    expect(within(week).getByRole('button', { name: /skipped, today$/ })).toBeVisible();
    // Logging still works on a skipped day.
    expect(screen.getByRole('link', { name: 'Start session' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Undo skip' }));
    expect(await screen.findByRole('button', { name: 'Skip this day' })).toBeVisible();
    const undo = calls.filter((c) => c.path === '/api/edit/save').at(-1)?.body as {
      data: { days: Record<string, unknown>[] };
    };
    expect(undo.data.days[0]).not.toHaveProperty('skipped');
  });

  it('changes this day’s plan from Today, and Log starts from the new plan', async () => {
    const calls = stubApi(withPlan);
    const { container } = render(<App />);
    expect(await screen.findByRole('heading', { name: 'Mesocycle 5, week 1 day 1' })).toBeVisible();
    const user = userEvent.setup();
    const saves = () => calls.filter((c) => c.path === '/api/edit/save');

    // Cancel leaves the plan as it was.
    await user.click(screen.getByRole('button', { name: 'Change this day’s plan' }));
    let editor = screen.getByRole('region', { name: 'Change this day’s plan' });
    // The day's own buttons step aside while its plan is open.
    expect(screen.queryByRole('link', { name: 'Start session' })).not.toBeInTheDocument();
    await user.click(within(editor).getByRole('button', { name: 'Remove' }));
    expect(within(editor).getByText('Unsaved changes.')).toBeVisible();
    await user.click(within(editor).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('2 × 3 @ 275 lb')).toBeVisible();
    expect(saves()).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Change this day’s plan' }));
    editor = screen.getByRole('region', { name: 'Change this day’s plan' });
    const save = within(editor).getByRole('button', { name: 'Save plan' });
    expect(save).toBeDisabled();
    await user.click(within(editor).getByRole('button', { name: 'Edit' }));
    const sets = within(editor).getByLabelText('Sets');
    await user.clear(sets);
    await user.type(sets, '1');
    expect(within(editor).getByText('Finish the open exercise to save.')).toBeVisible();
    expect(save).toBeDisabled();
    await user.click(within(editor).getByRole('button', { name: 'Done' }));
    expect(within(editor).getByText('1 × 3 @ 275 lb')).toBeVisible();
    await expectNoAxeViolations(container);
    await user.click(save);

    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: 'Change this day’s plan' }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText('1 × 3 @ 275 lb')).toBeVisible();
    expect(saves()).toHaveLength(1);
    const body = saves()[0]?.body as {
      kind: string;
      id: string;
      data: { days: { date: string; items: { id: string; sets: number }[] }[] };
    };
    expect(body).toMatchObject({ kind: 'block', id: 'b1' });
    expect(body.data.days[0]?.date).toBe(today);
    expect(body.data.days[0]?.items).toEqual([expect.objectContaining({ id: 'rx1', sets: 1 })]);

    await user.click(screen.getByRole('link', { name: 'Start session' }));
    expect(await screen.findByRole('button', { name: 'Set 1 done' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Set 2 done' })).not.toBeInTheDocument();
  });

  it('moves the day to another date, and refuses a date that already has a planned day', async () => {
    const [b1] = withPlan.blocks;
    if (!b1) throw new Error('setup');
    const twoAway = addDays(today, 2);
    const calls = stubApi({
      ...withPlan,
      blocks: [
        {
          ...b1,
          data: {
            ...b1.data,
            daysPerWeek: 2,
            days: [...b1.data.days, { week: 1, day: 2, date: twoAway, items: [] }],
          },
        },
      ],
    });
    const { container } = render(<App />);
    expect(await screen.findByRole('heading', { name: 'Mesocycle 5, week 1 day 1' })).toBeVisible();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Move to another day' }));
    const form = screen.getByRole('form', { name: 'Move this day' });
    const input = within(form).getByLabelText('New date');
    expect(input).toHaveValue(addDays(today, 1));
    await expectNoAxeViolations(container);

    fireEvent.change(input, { target: { value: twoAway } });
    await user.click(within(form).getByRole('button', { name: 'Move day' }));
    expect(within(form).getByRole('alert')).toHaveTextContent(
      /already has Mesocycle 5, week 1 day 2\. Pick another day/,
    );
    expect(calls.some((c) => c.path === '/api/edit/save')).toBe(false);
    fireEvent.change(input, { target: { value: addDays(today, -1) } });
    await user.click(within(form).getByRole('button', { name: 'Move day' }));
    expect(within(form).getByRole('alert')).toHaveTextContent(
      /Mesocycle 5 starts .*\. Pick that day/,
    );

    fireEvent.change(input, { target: { value: addDays(today, 1) } });
    await user.click(within(form).getByRole('button', { name: 'Move day' }));
    const save = calls.filter((c) => c.path === '/api/edit/save').at(-1)?.body as {
      id: string;
      data: { days: { week: number; day: number; date?: string }[] };
    };
    expect(save.id).toBe('b1');
    expect(save.data.days.map((d) => d.date)).toEqual([addDays(today, 1), twoAway]);
    // Today follows the day to its new date.
    expect(await screen.findByText('Tomorrow', { exact: false })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Mesocycle 5, week 1 day 1' })).toBeVisible();
  });

  it('shows what was done on a logged day, the plan under it, exercises added and the note', async () => {
    const pushdown = {
      id: 'pd',
      data: {
        name: 'One Arm Tricep Pushdown',
        aliases: [],
        role: 'accessory',
        primary: ['triceps'],
        secondary: [],
        loadType: 'machine',
        defaultUnit: 'lb',
      },
    };
    stubApi({ ...withPlan, exercises: [...withPlan.exercises, pushdown] }, [
      {
        id: 's1',
        data: {
          athleteId: 'a1',
          date: today,
          planned: { blockId: 'b1', week: 1, day: 1 },
          type: 'normal',
          entries: [
            {
              exerciseId: 'sq',
              prescriptionId: 'rx1',
              sets: [{ load: lb(280), reps: 3, tag: 'working', made: true, repTime: 1.1 }],
            },
            {
              exerciseId: 'pd',
              sets: [1, 2].map(() => ({ load: lb(30), reps: 12, tag: 'working', made: true })),
            },
          ],
          notes: 'Felt quick off the floor',
          createdAt: `${today}T18:00:00.000Z`,
        },
      },
    ]);
    const { container } = render(<App />);
    const done = await screen.findByText('1 × 3 @ 280 · 1.1s');
    // The session's notes sit under the exercises, once the session is done.
    const note = screen.getByText('Felt quick off the floor');
    expect(note).toBeVisible();
    const list = done.closest('ol');
    if (!list) throw new Error('The exercises have no list.');
    expect(list.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(done).toHaveClass('scoreboard');
    expect(screen.getByText('Planned: 2 × 3 @ 275 lb')).toBeVisible();
    const added = screen.getByText('One Arm Tricep Pushdown').closest('li');
    if (!added) throw new Error('The added exercise has no row.');
    expect(within(added).getByText('2 × 12 @ 30')).toHaveClass('scoreboard');
    expect(within(added).getByText('Added in this session, not in the plan')).toBeVisible();
    await expectNoAxeViolations(container);
    expect(screen.getByRole('link', { name: 'Edit this session' })).toHaveAttribute(
      'href',
      '/log?session=s1',
    );
    const week = screen.getByRole('group', { name: 'This week' });
    expect(within(week).getByRole('button', { name: /logged, today$/ })).toBeVisible();
  });

  describe('last warm-up, single and back-offs', () => {
    const line = { exerciseId: 'sq', sets: 1, reps: { kind: 'fixed', n: 1 } };
    const joined = () => {
      const plan = structuredClone(withPlan);
      const day = plan.blocks[0]?.data.days[0];
      if (day)
        Object.assign(day, {
          items: [
            {
              ...line,
              id: 'lwu',
              load: { kind: 'weight', weight: lb(210) },
              tag: 'last-warm-up',
            },
            { ...line, id: 'top', load: { kind: 'open' }, rpe: { min: 8, max: 8 }, tag: 'top' },
            {
              id: 'bo',
              exerciseId: 'sq',
              sets: 3,
              reps: { kind: 'fixed', n: 4 },
              load: { kind: 'ofSingle', percent: 85, roundTo: 5 },
              tag: 'back-off',
            },
          ],
        });
      return plan;
    };
    const step = (name: string) => within(screen.getByRole('region', { name }));

    it('suggests the single, then fills the back-offs from the one lifted', async () => {
      const calls = stubApi(joined());
      window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
      const { container } = render(<App />);
      const user = userEvent.setup();
      // One card: the exercise is named once, with its steps under it.
      expect(await screen.findAllByRole('heading', { name: 'Squat' })).toHaveLength(1);
      expect(
        step('Single').getByText('Log the last warm-up with its RPE to get a weight to try.'),
      ).toBeVisible();
      expect(
        step('Back-offs').getByText('Fills in from today’s single once it’s done.'),
      ).toBeVisible();

      const warmUp = step('Last warm-up');
      await user.click(warmUp.getByRole('button', { name: 'Set 1 done' }));
      expect(
        step('Single').getByText('Rate the last warm-up’s RPE to get a weight to try.'),
      ).toBeVisible();
      await user.click(warmUp.getByRole('button', { name: 'Edit set 1' }));
      await user.selectOptions(warmUp.getByLabelText('RPE'), '7');
      await user.click(warmUp.getByRole('button', { name: 'Set 1 done' }));

      // Nothing is filled in for the single until the suggestion is tapped.
      const single = step('Single');
      expect(single.getByText('Try 217.5 lb for RPE 8.')).toBeVisible();
      expect(single.getByText('From 210 lb at RPE 7.')).toBeVisible();
      expect(single.getByLabelText('Load (lb)')).toHaveValue('');
      await user.click(single.getByRole('button', { name: 'Use 217.5 lb' }));
      expect(single.getByLabelText('Load (lb)')).toHaveValue('217.5');
      await expectNoAxeViolations(container);

      // They took 225 instead; the back-offs go by what was lifted.
      await user.clear(single.getByLabelText('Load (lb)'));
      await user.type(single.getByLabelText('Load (lb)'), '225');
      await user.click(single.getByRole('button', { name: 'Set 1 done' }));
      const backOffs = step('Back-offs');
      expect(backOffs.getByLabelText('Load (lb)')).toHaveValue('190');
      expect(
        backOffs.getByText('85% of today’s 225 lb single is 191.25, to the nearest 5.'),
      ).toBeVisible();
      await user.click(backOffs.getByRole('button', { name: 'Set 1 done' }));
      await expectNoAxeViolations(container);
      await user.click(screen.getByRole('button', { name: 'Finish session' }));
      expect(calls.findLast((c) => c.path === '/api/edit/save')?.body).toMatchObject({
        data: {
          entries: [
            { prescriptionId: 'lwu', sets: [{ load: lb(210), rpe: 7 }] },
            { prescriptionId: 'top', sets: [{ load: lb(225), reps: 1 }] },
            { prescriptionId: 'bo', sets: [{ load: lb(190), reps: 4 }] },
          ],
        },
      });
    });

    it('fills a day with no single of its own from the week’s last one, and says which', async () => {
      const plan = joined();
      const day = plan.blocks[0]?.data.days[0];
      if (day) Object.assign(day, { items: (day.items as unknown[]).slice(2) });
      const monday = addDays(today, -2);
      stubApi(plan, [
        {
          id: 's0',
          data: {
            athleteId: 'a1',
            date: monday,
            type: 'normal',
            entries: [
              { exerciseId: 'sq', sets: [{ load: lb(225), reps: 1, tag: 'top', made: true }] },
            ],
            createdAt: `${monday}T18:00:00.000Z`,
          },
        },
      ]);
      window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
      render(<App />);
      await screen.findByRole('heading', { name: 'Squat' });
      expect(screen.getByLabelText('Load (lb)')).toHaveValue('190');
      expect(
        screen.getByText(
          `85% of the 225 lb single from ${formatDay(monday)} is 191.25, to the nearest 5.`,
        ),
      ).toBeVisible();
    });

    it('asks for the back-off weight after a missed single', async () => {
      stubApi(joined());
      window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
      render(<App />);
      const user = userEvent.setup();
      await screen.findByRole('heading', { name: 'Squat' });
      const single = step('Single');
      await user.type(single.getByLabelText('Load (lb)'), '225');
      await user.click(single.getByLabelText('Missed'));
      await user.click(single.getByRole('button', { name: 'Set 1 done' }));
      const backOffs = step('Back-offs');
      expect(
        backOffs.getByText('Today’s single was missed, so choose this weight yourself.'),
      ).toBeVisible();
      expect(backOffs.getByLabelText('Load (lb)')).toHaveValue('');
    });

    it('says to choose the weight when the single was taken off', async () => {
      stubApi(joined());
      window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
      render(<App />);
      const user = userEvent.setup();
      await screen.findByRole('heading', { name: 'Squat' });
      await user.click(screen.getByRole('button', { name: 'Remove Squat single' }));
      expect(
        step('Back-offs').getByText('No single to count from, so choose this weight yourself.'),
      ).toBeVisible();
    });

    it('keeps a removed set’s Undo when the warm-up goes or the card moves', async () => {
      const plan = joined();
      const [squat] = plan.exercises;
      if (squat) {
        const row = {
          ...squat,
          id: 'row',
          data: { ...squat.data, name: 'Row', role: 'variation' },
        };
        plan.exercises.push(row);
      }
      plan.blocks[0]?.data.days[0]?.items.push({
        id: 'row',
        exerciseId: 'row',
        sets: 2,
        reps: { kind: 'fixed', n: 8 },
        load: { kind: 'weight', weight: lb(100) },
        tag: 'working',
      });
      stubApi(plan);
      window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
      render(<App />);
      const user = userEvent.setup();
      await screen.findByRole('heading', { name: 'Squat' });
      await user.click(step('Back-offs').getByRole('button', { name: 'Remove last set' }));
      const undo = { name: 'Undo removing Set 3' };
      await user.click(screen.getByRole('button', { name: 'Remove Squat last warm-up' }));
      expect(screen.getByRole('button', undo)).toBeVisible();
      await user.click(screen.getByRole('button', { name: 'Move Squat down' }));
      expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent('Row');
      expect(screen.getByRole('button', undo)).toBeVisible();
      // An exercise on its own card keeps its Undo when it moves, too.
      await user.click(step('Row').getByRole('button', { name: 'Remove last set' }));
      await user.click(screen.getByRole('button', { name: 'Move Row down' }));
      expect(step('Row').getByRole('button', { name: 'Undo removing Set 2' })).toBeVisible();
    });

    it('keeps the card together when a step is removed and brought back', async () => {
      stubApi(joined());
      window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
      render(<App />);
      const user = userEvent.setup();
      await screen.findByRole('heading', { name: 'Squat' });
      await user.click(screen.getByRole('button', { name: 'Remove Squat single' }));
      expect(screen.getAllByRole('heading', { name: 'Squat' })).toHaveLength(1);
      await user.click(screen.getByRole('button', { name: 'Undo removing Squat' }));
      expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
        'Last warm-up',
        'Single',
        'Back-offs',
      ]);
    });
  });

  describe('swaps', () => {
    const exercise = (id: string, name: string) => ({
      id,
      data: {
        name,
        aliases: [],
        role: 'accessory',
        primary: ['triceps'],
        secondary: [],
        loadType: 'machine',
        defaultUnit: 'lb',
      },
    });
    const ext = (id: string) => ({
      id,
      exerciseId: 'ext',
      sets: 1,
      reps: { kind: 'amrap' },
      load: { kind: 'weight', weight: lb(40) },
      tag: 'working',
    });
    const [block] = withPlan.blocks;
    if (!block) throw new Error('test setup: no block');
    const swapPlan = {
      ...withPlan,
      exercises: [
        ...withPlan.exercises,
        exercise('ext', 'Tricep Extension'),
        exercise('pd', 'One Arm Tricep Pushdown'),
      ],
      blocks: [
        {
          id: 'b1',
          data: {
            ...block.data,
            weeks: 2,
            days: [
              { week: 1, day: 1, date: today, items: [ext('e1')] },
              { week: 2, day: 1, date: addDays(today, 7), items: [ext('e2')] },
            ],
          },
        },
      ],
    };

    it('swaps a planned exercise in Log, and saves what it replaced', async () => {
      const calls = stubApi(swapPlan);
      render(<App />);
      const user = userEvent.setup();
      await user.click(await screen.findByRole('link', { name: 'Start session' }));
      await user.click(await screen.findByRole('button', { name: 'Swap Tricep Extension' }));
      await user.selectOptions(screen.getByLabelText('Do instead'), 'One Arm Tricep Pushdown');
      await user.click(screen.getByRole('button', { name: 'Swap' }));
      expect(screen.getByRole('heading', { name: 'One Arm Tricep Pushdown' })).toBeVisible();
      expect(screen.getByText('Instead of Tricep Extension')).toBeVisible();
      await user.type(screen.getByLabelText('Reps'), '15');
      await user.click(screen.getByRole('button', { name: 'Set 1 done' }));
      await user.click(screen.getByRole('button', { name: 'Finish session' }));
      const save = calls.findLast((c) => c.path === '/api/edit/save');
      expect(save?.body).toMatchObject({
        kind: 'session',
        data: { entries: [{ exerciseId: 'pd', replaces: 'e1', sets: [{ reps: 15 }] }] },
      });
    });

    it('shows a swap on Today, and changes the plan from now on when asked', async () => {
      const calls = stubApi(swapPlan, [
        {
          id: 's1',
          data: {
            athleteId: 'a1',
            date: today,
            planned: { blockId: 'b1', week: 1, day: 1 },
            type: 'normal',
            entries: [
              {
                exerciseId: 'pd',
                replaces: 'e1',
                sets: [{ load: lb(30), reps: 12, tag: 'working', made: true }],
              },
            ],
            createdAt: `${today}T18:00:00.000Z`,
          },
        },
      ]);
      const { container } = render(<App />);
      const row = (await screen.findByText('One Arm Tricep Pushdown')).closest('li');
      if (!row) throw new Error('The swap has no row.');
      expect(within(row).getByText('1 × 12 @ 30')).toHaveClass('scoreboard');
      expect(
        within(row).getByText('Instead of Tricep Extension (1 × AMRAP @ 40 lb)'),
      ).toBeVisible();
      expect(within(row).getByText(/also day 1 of week 2/)).toBeVisible();
      expect(screen.queryByText('Not logged')).toBeNull();
      expect(screen.queryByText('Added in this session, not in the plan')).toBeNull();
      await expectNoAxeViolations(container);

      const user = userEvent.setup();
      await user.click(within(row).getByRole('button', { name: 'Use from now on' }));
      const saves = calls.filter((c) => c.path === '/api/edit/save').map((c) => c.body);
      expect(saves[0]).toMatchObject({
        kind: 'block',
        data: {
          days: [
            { items: [{ id: 'e1', exerciseId: 'pd' }] },
            { items: [{ id: 'e2', exerciseId: 'pd' }] },
          ],
        },
      });
      expect(saves[1]).toMatchObject({
        kind: 'session',
        id: 's1',
        data: { entries: [{ exerciseId: 'pd', prescriptionId: 'e1' }] },
      });
      // (The save also carries the record as it was, to catch a change made elsewhere.)
      const sent = JSON.stringify((saves[1] as { data: unknown }).data);
      expect(sent).not.toContain('replaces');
      expect(sent).not.toContain('createdAt');
      // Now it is the plan: done as planned, nothing left to offer.
      expect(await screen.findByText('Planned: 1 × AMRAP @ 40 lb')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Use from now on' })).toBeNull();
    });

    it('fixes only this day’s plan when the plan was written wrong', async () => {
      const calls = stubApi(swapPlan, [
        {
          id: 's1',
          data: {
            athleteId: 'a1',
            date: today,
            planned: { blockId: 'b1', week: 1, day: 1 },
            type: 'normal',
            entries: [
              {
                exerciseId: 'pd',
                replaces: 'e1',
                sets: [{ load: lb(30), reps: 12, tag: 'working', made: true }],
              },
            ],
            createdAt: `${today}T18:00:00.000Z`,
          },
        },
      ]);
      render(<App />);
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Fix this day’s plan' }));
      const block = calls.find((c) => c.path === '/api/edit/save')?.body;
      expect(block).toMatchObject({
        kind: 'block',
        data: {
          days: [
            { items: [{ id: 'e1', exerciseId: 'pd' }] },
            { items: [{ id: 'e2', exerciseId: 'ext' }] },
          ],
        },
      });
    });
  });

  it('starts from the gear worn last time and saves a change to it', async () => {
    const earlier = {
      id: 's0',
      data: {
        athleteId: 'a1',
        date: '2026-09-01',
        type: 'normal',
        gear: { sleeves: 'stiff', belt: true },
        entries: [
          {
            exerciseId: 'sq',
            sets: [{ load: lb(300), reps: 1, tag: 'top', made: true }],
          },
        ],
        createdAt: '2026-09-01T12:00:00.000Z',
      },
    };
    const calls = stubApi(withPlan, [earlier]);
    window.history.pushState({}, '', `/log?date=${today}&block=b1&week=1&day=1`);
    const { container } = render(<App />);
    const sleeves = await screen.findByLabelText('Knee sleeves');
    expect(sleeves).toHaveValue('stiff');
    expect(screen.getByLabelText('Belt')).toHaveValue('yes');
    await expectNoAxeViolations(container);
    const user = userEvent.setup();
    await user.selectOptions(sleeves, 'none');
    await user.click(screen.getByRole('button', { name: 'Set 1 done' }));
    await user.click(screen.getByRole('button', { name: 'Finish session' }));
    expect(calls.findLast((c) => c.path === '/api/edit/save')?.body).toMatchObject({
      data: { gear: { sleeves: 'none', belt: true } },
    });
  });

  it('saves each daily log box on its own when you leave it', async () => {
    const calls = stubApi(withPlan);
    const { container } = render(<App />);
    const user = userEvent.setup();
    const sent = () => calls.filter((c) => c.path === '/api/edit/day').map((c) => c.body);
    await user.type(await screen.findByLabelText('Bodyweight (lb)'), '201.5');
    expect(sent()).toEqual([]);
    await user.click(screen.getByLabelText('Steps'));
    await waitFor(() => {
      expect(sent()).toEqual([{ athleteId: 'a1', date: today, values: { bodyweight: lb(201.5) } }]);
    });
    expect(await screen.findByText('Bodyweight saved.')).toBeVisible();
    await user.type(screen.getByLabelText('Steps'), '12000{Enter}');
    await waitFor(() => {
      expect(sent()[1]).toEqual({ athleteId: 'a1', date: today, values: { steps: 12000 } });
    });
    await user.click(screen.getByRole('checkbox', { name: 'Incline walk done' }));
    await waitFor(() => {
      expect(sent()[2]).toEqual({
        athleteId: 'a1',
        date: today,
        values: { inclineWalk: { done: true } },
      });
    });
    await user.type(screen.getByLabelText('Calories'), 'lots');
    await user.tab();
    expect(await screen.findByText('Calories must be a number.')).toBeVisible();
    expect(sent()).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Save daily log' })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it('shows this week’s incline walk minutes against the weekly target', async () => {
    const monday = weekStart(today);
    const walkOn = (
      id: string,
      date: string,
      inclineWalk: { done: boolean; minutes?: number },
    ) => ({
      id,
      data: { athleteId: 'a1', date, inclineWalk, firstEntered: {} },
    });
    stubApi(
      {
        ...withPlan,
        targets: [
          {
            id: 't1',
            data: { athleteId: 'a1', effectiveFrom: monday, inclineWalkWeekMinutes: 150 },
          },
        ],
      },
      [],
      [
        walkOn('d1', monday, { done: true, minutes: 60 }),
        // One daily log per person per day: on a Monday, Monday's walk is today's.
        ...(monday === today ? [] : [walkOn('d2', today, { done: true })]),
        walkOn('d3', addDays(monday, -1), { done: true, minutes: 90 }),
        {
          id: 'd4',
          data: {
            athleteId: 'a2',
            date: today,
            inclineWalk: { done: true, minutes: 200 },
            firstEntered: {},
          },
        },
      ],
    );
    const { container } = render(<App />);
    const line = await screen.findByText(/This week:/);
    // Today's walk (no minutes) and Monday's, not last week's or the other athlete's.
    expect(line.closest('p')).toHaveTextContent(
      monday === today
        ? 'This week: 60 of 150 min, 1 walk.'
        : 'This week: 60 of 150 min, 2 walks, 1 without minutes.',
    );
    expect(screen.queryByText(/Target hit/)).toBeNull();
    await expectNoAxeViolations(container);
  });

  it('saves a daily log box when typing stops or the app is hidden, without leaving it', async () => {
    // On an iPhone, tapping the page doesn't leave a number box, and closing the app doesn't
    // either: a box that waited to be left lost what was typed.
    const calls = stubApi(withPlan);
    render(<App />);
    const user = userEvent.setup();
    const sent = () => calls.filter((c) => c.path === '/api/edit/day').map((c) => c.body);
    await user.type(await screen.findByLabelText('Bodyweight (lb)'), '201.5');
    await waitFor(
      () => {
        expect(sent()).toEqual([
          { athleteId: 'a1', date: today, values: { bodyweight: lb(201.5) } },
        ]);
      },
      { timeout: 4000 },
    );
    expect(await screen.findByText('Bodyweight saved.')).toBeVisible();
    expect(screen.getByLabelText('Bodyweight (lb)')).toHaveFocus();

    await user.type(screen.getByLabelText('Steps'), '9200');
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    try {
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await waitFor(() => {
        expect(sent()[1]).toEqual({ athleteId: 'a1', date: today, values: { steps: 9200 } });
      });
    } finally {
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
    }
    expect(sent()).toHaveLength(2);
  }, 10_000);

  it('shows what another device saved when you come back to the tab', async () => {
    const days: { id: string; data: unknown }[] = [];
    const sessions: { id: string; data: unknown }[] = [];
    stubApi(withPlan, sessions, days);
    render(<App />);
    const bw = await screen.findByLabelText('Bodyweight (lb)');
    expect(bw).toHaveValue('');
    expect(screen.getByRole('link', { name: 'Start session' })).toBeVisible();
    // Saved on the phone while this tab sat open.
    days.push({
      id: 'd1',
      data: { athleteId: 'a1', date: today, bodyweight: lb(214.6), firstEntered: {} },
    });
    sessions.push({
      id: 's1',
      data: {
        athleteId: 'a1',
        date: today,
        planned: { blockId: 'b1', week: 1, day: 1 },
        type: 'normal',
        entries: [],
        notes: 'Done on the phone',
        createdAt: `${today}T18:00:00.000Z`,
      },
    });
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5 * 60_000);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(await screen.findByText('Done on the phone')).toBeVisible();
    expect(screen.getByLabelText('Bodyweight (lb)')).toHaveValue('214.6');
    expect(screen.getByRole('link', { name: 'Edit this session' })).toBeVisible();
    vi.restoreAllMocks();
  });
});
