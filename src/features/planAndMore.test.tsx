/**
 * Plan (blocks list, new block, block editor) and More → Targets and Exercises, against a stubbed
 * API: what each screen shows and exactly what it sends to save.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app/App';
import { expectNoAxeViolations } from '../test/axe';
import { stubApi, type Call } from '../test/stubApi';

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

const exercise = (name: string, aliases: string[] = []) => ({
  name,
  aliases,
  role: 'competition',
  lift: 'squat',
  primary: ['quads'],
  secondary: [],
  loadType: 'barbell',
  defaultUnit: 'lb',
});

const rx = {
  id: 'rx1',
  exerciseId: 'sq',
  sets: 3,
  reps: { kind: 'fixed', n: 4 },
  load: { kind: 'weight', weight: { value: 270, unit: 'lb' } },
  tag: 'working',
};

const block = (name: string, startDate: string, status: string) => ({
  athleteId: 'a1',
  name,
  type: 'strength',
  startDate,
  weeks: 2,
  daysPerWeek: 1,
  status,
  days: [{ week: 1, day: 1, date: startDate, items: [rx] }],
});

const base = {
  athletes: [
    { id: 'a1', data: { name: 'Raymond', unit: 'lb', timedRep: 'last', archived: false } },
  ],
  exercises: [{ id: 'sq', data: exercise('Squat', ['Comp Squat']) }],
  blocks: [
    { id: 'b1', data: block('Mesocycle 3', '2026-09-28', 'done') },
    { id: 'b2', data: block('Mesocycle 4', '2026-11-02', 'active') },
  ],
  meets: [],
  notes: [],
  targets: [],
};

const saved = (calls: Call[]) =>
  calls.filter((c) => c.path === '/api/edit/save').map((c) => c.body);

/** The block editor saves by itself: wait until it says so. */
const allSaved = () => screen.findByText('All changes saved', undefined, { timeout: 4000 });

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Plan for another athlete', () => {
  it('shows the block’s own athlete, and logs its day for them, whichever tab was showing', async () => {
    const koby = {
      ...base,
      athletes: [
        ...base.athletes,
        { id: 'a2', data: { name: 'Koby', unit: 'lb', timedRep: 'last', archived: false } },
      ],
      blocks: [{ id: 'k1', data: { ...block('Mesocycle 1', today, 'active'), athleteId: 'a2' } }],
    };
    stubApi(koby);
    window.localStorage.setItem('athlete', 'a1');
    window.history.pushState({}, '', '/plan/k1');
    const { unmount } = render(<App />);
    const tabs = await screen.findByRole('group', { name: 'Athlete' });
    // The tabs and the block render together; the block selects its athlete in an effect just
    // after, so wait for that rather than checking the first render.
    await waitFor(() => {
      expect(within(tabs).getByRole('button', { name: 'Koby' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });
    unmount();

    // A log link for Koby's day, opened while Raymond's tab is showing, is Koby's session.
    window.localStorage.setItem('athlete', 'a1');
    window.history.pushState({}, '', `/log?date=${today}&block=k1&week=1&day=1`);
    render(<App />);
    expect(await screen.findByText(/^Koby ·/)).toBeVisible();
  });
});

describe('Plan', () => {
  it('lists blocks newest first and copies the latest block as a draft when asked to', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan');
    const { container } = render(<App />);
    const links = await screen.findAllByRole('link', { name: /Mesocycle/ });
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/plan/b2', '/plan/b1']);
    expect(
      within(screen.getByRole('link', { name: /Mesocycle 4/ })).getByText('Running'),
    ).toBeVisible();
    await expectNoAxeViolations(container);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'New block' }));
    await user.click(screen.getByRole('radio', { name: 'Copy a block' }));
    expect(screen.getByLabelText('Block to copy')).toHaveValue('b2');
    expect(screen.getByLabelText('Starts')).toHaveValue('2026-11-03');
    await expectNoAxeViolations(container);
    await user.type(screen.getByLabelText('Name'), 'Mesocycle 5');
    await user.click(screen.getByRole('button', { name: 'Create block' }));
    const [body] = saved(calls);
    expect(body).toMatchObject({
      kind: 'block',
      data: {
        name: 'Mesocycle 5',
        status: 'draft',
        // The day after Mesocycle 4's last planned date.
        startDate: '2026-11-03',
        days: [{ week: 1, day: 1, date: '2026-11-03', items: [{ exerciseId: 'sq', sets: 3 }] }],
      },
    });
  });

  it('starts a new block blank, with nothing taken from the latest one', async () => {
    const peaking = {
      ...base,
      blocks: [
        {
          id: 'b2',
          data: {
            ...block('Q1', '2026-11-02', 'draft'),
            type: 'peaking',
            weeks: 15,
            daysPerWeek: 6,
          },
        },
      ],
    };
    const calls = stubApi(peaking);
    window.history.pushState({}, '', '/plan');
    const { container } = render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'New block' }));
    expect(screen.getByRole('radio', { name: 'Blank' })).toBeChecked();
    expect(screen.getByLabelText('Type')).toHaveValue('strength');
    expect(screen.getByLabelText('Starts')).toHaveValue(today);
    expect(screen.getByLabelText('Weeks')).toHaveValue('');
    expect(screen.getByLabelText('Days per week')).toHaveValue('');
    await expectNoAxeViolations(container);

    // Its length is asked for, never guessed.
    await user.type(screen.getByLabelText('Name'), 'Acclimation');
    await user.click(screen.getByRole('button', { name: 'Create block' }));
    expect(screen.getByText('Weeks must be 1–20 and days per week 1–7.')).toBeVisible();
    expect(saved(calls)).toHaveLength(0);

    await user.type(screen.getByLabelText('Weeks'), '1');
    await user.type(screen.getByLabelText('Days per week'), '3');
    await user.click(screen.getByRole('button', { name: 'Create block' }));
    expect(saved(calls)[0]).toEqual({
      kind: 'block',
      data: {
        athleteId: 'a1',
        name: 'Acclimation',
        type: 'strength',
        startDate: today,
        weeks: 1,
        daysPerWeek: 3,
        status: 'draft',
        days: [],
      },
    });
  });

  it('copies any earlier block, and leaves nothing of it behind when switched back to blank', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'New block' }));
    await user.click(screen.getByRole('radio', { name: 'Copy a block' }));
    await user.selectOptions(screen.getByLabelText('Block to copy'), 'b1');
    expect(screen.getByLabelText('Starts')).toHaveValue('2026-09-29');

    await user.click(screen.getByRole('radio', { name: 'Blank' }));
    expect(screen.getByLabelText('Starts')).toHaveValue(today);
    expect(screen.getByLabelText('Weeks')).toHaveValue('');

    // A start date typed in is kept whichever way the block starts.
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '2026-12-28' } });
    await user.click(screen.getByRole('radio', { name: 'Copy a block' }));
    expect(screen.getByLabelText('Starts')).toHaveValue('2026-12-28');
    await user.type(screen.getByLabelText('Name'), 'Again');
    await user.click(screen.getByRole('button', { name: 'Create block' }));
    expect(saved(calls)[0]).toMatchObject({
      data: { name: 'Again', weeks: 2, days: [{ date: '2026-12-28', items: [{ sets: 3 }] }] },
    });
  });

  it('says so when the block picked to copy has no exercises', async () => {
    const empty = { ...block('Acclimation', '2026-12-26', 'draft'), days: [] };
    stubApi({ ...base, blocks: [...base.blocks, { id: 'b3', data: empty }] });
    window.history.pushState({}, '', '/plan');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'New block' }));
    await user.click(screen.getByRole('radio', { name: 'Copy a block' }));
    await user.selectOptions(screen.getByLabelText('Block to copy'), 'b3');
    const warning = 'Acclimation has no exercises yet, so the copy will be empty too.';
    expect(screen.getByText(warning)).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Block to copy'), 'b2');
    expect(screen.queryByText(warning)).toBeNull();
  });

  it.each(['list', 'grid'])('adds a single with its back-offs in one go (%s)', async (layout) => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    const user = userEvent.setup();
    await screen.findByRole('heading', { level: 1, name: 'Mesocycle 4' });
    if (layout === 'grid') {
      await user.click(screen.getByRole('radio', { name: 'Weeks side by side' }));
      await user.click(screen.getByRole('button', { name: 'Add an exercise to week 1 day 1' }));
    } else await user.click(screen.getByRole('button', { name: 'Add exercise' }));
    await user.click(screen.getByRole('radio', { name: 'Single + back-offs' }));
    await user.selectOptions(screen.getByLabelText('Exercise'), 'sq');
    await user.type(screen.getByLabelText(/^Weight \(lb\)/), '210');
    // The coach's share for sets of 4, by the single's RPE, until another is typed.
    const percent = screen.getByLabelText('% of the single');
    expect(percent).toHaveValue('82');
    await user.selectOptions(screen.getByLabelText('Single at RPE'), '7');
    expect(percent).toHaveValue('85');
    await user.selectOptions(screen.getByLabelText('Single at RPE'), '8');
    await user.clear(percent);
    await user.type(percent, '85');
    expect(
      screen.getByText('For example, a 225 lb single gives back-offs at 190 lb.'),
    ).toBeVisible();
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole('radio', { name: '2.5 lb' }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await allSaved();
    const body = saved(calls).at(-1);
    const one = { exerciseId: 'sq', sets: 1, reps: { kind: 'fixed', n: 1 } };
    expect(body).toMatchObject({
      data: {
        days: [
          {
            items: [
              { id: 'rx1' },
              {
                ...one,
                load: { kind: 'weight', weight: { value: 210, unit: 'lb' } },
                tag: 'last-warm-up',
              },
              { ...one, load: { kind: 'open' }, rpe: { min: 8, max: 8 }, tag: 'top' },
              {
                exerciseId: 'sq',
                sets: 3,
                reps: { kind: 'fixed', n: 4 },
                load: { kind: 'ofSingle', percent: 85, roundTo: 2.5 },
                tag: 'back-off',
              },
            ],
          },
        ],
      },
    });
  });

  it('changes a line to a share of the single, and refuses a weight typed as one', async () => {
    stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.selectOptions(screen.getByLabelText('Load as'), 'ofSingle');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('The share of the single must be 40–100%.')).toBeVisible();
    await user.clear(screen.getByLabelText('Percent'));
    await user.type(screen.getByLabelText('Percent'), '82');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('3 × 4 @ 82% of the single')).toBeVisible();
  });

  it('edits a prescription, copies the week with a load step, and saves it all by itself', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Mesocycle 4' })).toBeVisible();
    expect(screen.getByText('3 × 4 @ 270 lb')).toBeVisible();
    const user = userEvent.setup();
    expect(screen.getByText('All changes saved')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const sets = screen.getByLabelText('Sets');
    await user.clear(sets);
    await user.type(sets, '4');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('4 × 4 @ 270 lb')).toBeVisible();
    expect(screen.getByText('Saving…')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Copy to week 2' }));
    expect(screen.getByRole('button', { name: 'Week 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('4 × 4 @ 275 lb')).toBeVisible();
    await expectNoAxeViolations(container);

    await allSaved();
    const body = saved(calls).at(-1);
    expect(body).toMatchObject({ kind: 'block', id: 'b2' });
    const days = (body as { data: { days: { week: number; date: string }[] } }).data.days;
    expect(days.map((d) => [d.week, d.date])).toEqual([
      [1, '2026-11-02'],
      [2, '2026-11-09'],
    ]);
  });

  it('fills one line across weeks with phases, a step and a held week, then saves', async () => {
    const weekly = (w: number) => ({
      week: w,
      day: 1,
      date: `2026-11-${String(w * 7 - 5).padStart(2, '0')}`,
      items: [{ ...rx, id: `rx${String(w)}` }],
    });
    const four = {
      ...base,
      blocks: [
        {
          id: 'b2',
          data: {
            ...block('Mesocycle 4', '2026-11-02', 'draft'),
            weeks: 4,
            days: [1, 2, 3, 4].map(weekly),
          },
        },
      ],
    };
    const calls = stubApi(four);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Fill across weeks' }));
    expect(screen.getByRole('heading', { name: 'Fill Squat across weeks' })).toHaveFocus();

    const start = screen.getByLabelText('Week 1 load (lb)');
    await user.clear(start);
    await user.type(start, '190');
    await user.click(screen.getByRole('button', { name: 'Add a phase' }));
    const from = screen.getAllByLabelText('From week')[0];
    if (!from) throw new Error('no phase week');
    await user.type(from, '3');
    const sets = screen.getAllByLabelText('Sets')[1];
    const reps = screen.getAllByLabelText('Reps')[1];
    if (!sets || !reps) throw new Error('no phase fields');
    await user.clear(sets);
    await user.type(sets, '4');
    await user.clear(reps);
    await user.type(reps, '3');
    await user.selectOptions(screen.getByLabelText('Week 3'), 'hold');
    const weeks = within(screen.getByRole('list', { name: 'Weeks' }));
    expect(weeks.getByText('3 × 4 @ 192.5 lb')).toBeVisible();
    expect(weeks.getByText('4 × 3 @ 192.5 lb')).toBeVisible();
    expect(weeks.getByText('4 × 3 @ 195 lb')).toBeVisible();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('button', { name: 'Fill 4 weeks' }));
    await allSaved();
    const days = (saved(calls).at(-1) as { data: { days: { items: Record<string, unknown>[] }[] } })
      .data.days;
    expect(days.map((d) => d.items[0])).toEqual([
      { ...rx, id: 'rx1', load: { kind: 'weight', weight: { value: 190, unit: 'lb' } } },
      { ...rx, id: 'rx2', load: { kind: 'weight', weight: { value: 192.5, unit: 'lb' } } },
      {
        ...rx,
        id: 'rx3',
        sets: 4,
        reps: { kind: 'fixed', n: 3 },
        load: { kind: 'weight', weight: { value: 192.5, unit: 'lb' } },
      },
      {
        ...rx,
        id: 'rx4',
        sets: 4,
        reps: { kind: 'fixed', n: 3 },
        load: { kind: 'weight', weight: { value: 195, unit: 'lb' } },
      },
    ]);
  });

  it('copies a week with the step on lifts only, unless Everything is chosen', async () => {
    const withCurl = {
      ...base,
      exercises: [
        ...base.exercises,
        {
          id: 'curl',
          data: { ...exercise('Curl'), role: 'accessory', lift: undefined, loadType: 'dumbbell' },
        },
      ],
      blocks: [
        {
          id: 'b2',
          data: {
            ...block('Mesocycle 4', '2026-11-02', 'active'),
            days: [
              {
                week: 1,
                day: 1,
                date: '2026-11-02',
                items: [
                  rx,
                  {
                    ...rx,
                    id: 'rx9',
                    exerciseId: 'curl',
                    load: { kind: 'weight', weight: { value: 30, unit: 'lb' } },
                  },
                ],
              },
            ],
          },
        },
      ],
    };
    stubApi(withCurl);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Copy to week 2' }));
    expect(screen.getByText('3 × 4 @ 275 lb')).toBeVisible();
    expect(screen.getByText('3 × 4 @ 30 lb')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Week 1' }));
    await user.click(screen.getByRole('radio', { name: 'Everything' }));
    await user.click(screen.getByRole('button', { name: 'Copy to week 2' }));
    expect(screen.getByText('3 × 4 @ 35 lb')).toBeVisible();
  });

  it('adds an exercise to a day only once it is complete', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('Choose an exercise.')).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Exercise'), 'sq');
    await user.selectOptions(screen.getByLabelText('Load as'), 'open');
    await user.selectOptions(screen.getByLabelText('RPE from'), '8');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await allSaved();
    const items = (
      saved(calls).at(-1) as { data: { days: { items: Record<string, unknown>[] }[] } }
    ).data.days[0]?.items;
    expect(items?.[1]).toMatchObject({
      exerciseId: 'sq',
      sets: 3,
      reps: { kind: 'fixed', n: 5 },
      load: { kind: 'open' },
      rpe: { min: 8, max: 8 },
    });
  });
});

describe('Parking lot', () => {
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const idea = (text: string, createdAt: string, rest: object = {}) => ({
    athleteId: 'a1',
    text,
    status: 'parked',
    createdAt,
    ...rest,
  });
  const withIdeas = {
    ...base,
    ideas: [
      { id: 'i1', data: idea('Conventional as the main deadlift', ago(50)) },
      { id: 'i2', data: idea('Cable lateral raises on Sunday', ago(3)) },
      {
        id: 'i3',
        data: idea('Speed work', ago(90), { status: 'dropped', decidedOn: '2026-11-01' }),
      },
      { id: 'k1', data: { ...idea('Koby’s idea', ago(1)), athleteId: 'a2' } },
    ],
  };

  it('shows how long each idea has waited, parks a new one, and marks one tried', async () => {
    const calls = stubApi(withIdeas);
    window.history.pushState({}, '', '/plan');
    const { container } = render(<App />);
    const lot = await screen.findByRole('region', { name: 'Parking lot' });
    expect(within(lot).getByText('Parked 7 weeks, ready to consider')).toBeVisible();
    expect(within(lot).getByText(/^Parked [23] days$/)).toBeVisible();
    expect(within(lot).queryByText('Koby’s idea')).toBeNull();
    const decided = within(lot).getByRole('region', { name: 'Decided' });
    expect(within(decided).getByText('Speed work')).toBeVisible();
    await expectNoAxeViolations(container);

    const user = userEvent.setup();
    await user.type(within(lot).getByLabelText('New idea'), 'Belt squats instead of hack');
    await user.click(within(lot).getByRole('button', { name: 'Park it' }));
    await user.click(
      within(lot).getByRole('button', { name: 'Mark tried: Cable lateral raises on Sunday' }),
    );
    expect(saved(calls)).toEqual([
      {
        kind: 'idea',
        data: { athleteId: 'a1', text: 'Belt squats instead of hack', status: 'parked' },
      },
      expect.objectContaining({
        kind: 'idea',
        id: 'i2',
        data: { ...withIdeas.ideas[1]?.data, status: 'tried', decidedOn: today },
      }),
    ]);
  });

  it('says so when nothing is parked', async () => {
    stubApi(base);
    window.history.pushState({}, '', '/plan');
    render(<App />);
    const lot = await screen.findByRole('region', { name: 'Parking lot' });
    expect(within(lot).getByText('Nothing parked.')).toBeVisible();
  });
});

describe('Reps per set', () => {
  it('plans each set’s own reps, and a new set starts at the last one', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.selectOptions(screen.getByLabelText('Exercise'), 'sq');
    const sets = screen.getByLabelText('Sets');
    await user.clear(sets);
    await user.type(sets, '2');
    await user.selectOptions(screen.getByLabelText('Reps as'), 'perSet');
    expect(screen.queryByLabelText('Reps')).not.toBeInTheDocument();
    const first = screen.getByLabelText('Set 1');
    await user.clear(first);
    await user.type(first, '9');
    const second = screen.getByLabelText('Set 2');
    await user.clear(second);
    await user.type(second, '8');
    await user.type(screen.getByLabelText('Load'), '60');
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('9, 8 @ 60 lb')).toBeVisible();

    // A third set copies the last set's reps until it's changed.
    const [, editNew] = screen.getAllByRole('button', { name: 'Edit' });
    if (!editNew) throw new Error('The new exercise has no Edit button.');
    await user.click(editNew);
    await user.clear(screen.getByLabelText('Sets'));
    await user.type(screen.getByLabelText('Sets'), '3');
    expect(screen.getByLabelText('Set 3')).toHaveValue('8');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('9, 8, 8 @ 60 lb')).toBeVisible();

    await allSaved();
    const items = (
      saved(calls).at(-1) as { data: { days: { items: Record<string, unknown>[] }[] } }
    ).data.days[0]?.items;
    expect(items?.[1]).toMatchObject({ sets: 3, reps: { kind: 'perSet', each: [9, 8, 8] } });
  });

  it('asks for every set’s reps', async () => {
    stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.selectOptions(screen.getByLabelText('Exercise'), 'sq');
    await user.selectOptions(screen.getByLabelText('Reps as'), 'perSet');
    await user.clear(screen.getByLabelText('Set 2'));
    await user.selectOptions(screen.getByLabelText('Load as'), 'open');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('Give every set 1–100 reps.')).toBeVisible();
  });
});

describe('Weight per set', () => {
  it('plans each set’s own weight, and a new set starts at the last one', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.selectOptions(screen.getByLabelText('Exercise'), 'sq');
    const sets = screen.getByLabelText('Sets');
    await user.clear(sets);
    await user.type(sets, '2');
    await user.clear(screen.getByLabelText('Reps'));
    await user.type(screen.getByLabelText('Reps'), '1');
    await user.selectOptions(screen.getByLabelText('Load as'), 'perSet');
    expect(screen.queryByLabelText('Load')).not.toBeInTheDocument();
    const weights = screen.getByRole('group', { name: 'Weight per set' });
    await user.type(within(weights).getByLabelText('Set 1'), '410');
    const second = within(weights).getByLabelText('Set 2');
    await user.clear(second);
    await user.type(second, '430');
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('2 × 1 @ 410, 430 lb')).toBeVisible();

    const [, editNew] = screen.getAllByRole('button', { name: 'Edit' });
    if (!editNew) throw new Error('The new exercise has no Edit button.');
    await user.click(editNew);
    await user.clear(screen.getByLabelText('Sets'));
    await user.type(screen.getByLabelText('Sets'), '3');
    const again = screen.getByRole('group', { name: 'Weight per set' });
    expect(within(again).getByLabelText('Set 3')).toHaveValue('430');
    await user.clear(within(again).getByLabelText('Set 3'));
    await user.type(within(again).getByLabelText('Set 3'), '450');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('3 × 1 @ 410, 430, 450 lb')).toBeVisible();

    await allSaved();
    const items = (
      saved(calls).at(-1) as { data: { days: { items: Record<string, unknown>[] }[] } }
    ).data.days[0]?.items;
    expect(items?.[1]).toMatchObject({
      sets: 3,
      load: { kind: 'perSet', unit: 'lb', each: [410, 430, 450] },
    });
  });

  it('asks for every set’s weight', async () => {
    stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.selectOptions(screen.getByLabelText('Exercise'), 'sq');
    await user.selectOptions(screen.getByLabelText('Load as'), 'perSet');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('Give every set a weight (0–2000).')).toBeVisible();
  });
});

describe('Steps from last time', () => {
  const withMachine = {
    ...base,
    exercises: [
      ...base.exercises,
      {
        id: 'pd',
        data: {
          ...exercise('Lat Pulldown'),
          role: 'accessory',
          lift: undefined,
          primary: ['lats'],
          loadType: 'machine',
        },
      },
    ],
  };

  it('plans a machine’s load as steps from last time, without a weight', async () => {
    const calls = stubApi(withMachine);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    // Only a machine offers it: a barbell's steps are known.
    await user.selectOptions(screen.getByLabelText('Exercise'), 'sq');
    expect(screen.queryByRole('option', { name: 'Steps from last time' })).toBeNull();
    await user.selectOptions(screen.getByLabelText('Exercise'), 'pd');
    await user.selectOptions(screen.getByLabelText('Load as'), 'step');
    expect(screen.queryByLabelText('Load')).not.toBeInTheDocument();
    const steps = screen.getByLabelText('Steps');
    expect(steps).toHaveValue('1');
    expect(steps).toHaveAccessibleDescription(/heaviest working set of their last session/);
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('3 × 5 @ 1 step up')).toBeVisible();

    // Editing keeps the choice; the same weight is one of the steps.
    const [, editNew] = screen.getAllByRole('button', { name: 'Edit' });
    if (!editNew) throw new Error('The new exercise has no Edit button.');
    await user.click(editNew);
    expect(screen.getByLabelText('Load as')).toHaveValue('step');
    await user.selectOptions(screen.getByLabelText('Steps'), 'Same weight');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText('3 × 5 @ last time’s weight')).toBeVisible();

    await allSaved();
    const items = (
      saved(calls).at(-1) as { data: { days: { items: Record<string, unknown>[] }[] } }
    ).data.days[0]?.items;
    expect(items?.[1]).toMatchObject({ exerciseId: 'pd', load: { kind: 'step', steps: 0 } });
  });

  it('refuses steps once the exercise is changed to one that isn’t a machine', async () => {
    stubApi(withMachine);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.selectOptions(screen.getByLabelText('Exercise'), 'pd');
    await user.selectOptions(screen.getByLabelText('Load as'), 'step');
    await user.selectOptions(screen.getByLabelText('Exercise'), 'sq');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(
      screen.getByText('“Steps from last time” is for machines. Choose another load.'),
    ).toBeVisible();
  });
});

describe('Weeks side by side', () => {
  const twoWeeks = {
    ...base,
    blocks: [
      {
        id: 'b3',
        data: {
          ...block('Mesocycle 5', '2026-11-02', 'active'),
          days: [
            { week: 1, day: 1, date: '2026-11-02', items: [rx] },
            {
              week: 2,
              day: 1,
              date: '2026-11-09',
              items: [
                { ...rx, id: 'rx2', load: { kind: 'weight', weight: { value: 275, unit: 'lb' } } },
              ],
            },
          ],
        },
      },
    ],
  };

  it('edits any week from one grid, shows the change on the week before, and remembers it', async () => {
    const calls = stubApi(twoWeeks);
    window.history.pushState({}, '', '/plan/b3?view=edit');
    const { container, unmount } = render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: 'Weeks side by side' }));
    const day = screen.getByRole('region', { name: 'Day 1' });
    expect(within(day).getByRole('columnheader', { name: /Week 2/ })).toBeVisible();
    expect(
      within(day).getByRole('button', {
        name: 'Week 2: Squat, 3 × 4 @ 275, +5 on the week before. Edit',
      }),
    ).toBeVisible();
    await expectNoAxeViolations(container);

    await user.click(within(day).getByRole('button', { name: /^Week 2: Squat/ }));
    expect(within(day).getByRole('heading', { name: /^Week 2, .*: Squat$/ })).toBeVisible();
    await user.clear(screen.getByLabelText('Sets'));
    await user.type(screen.getByLabelText('Sets'), '5');
    await user.clear(screen.getByLabelText('Load'));
    await user.type(screen.getByLabelText('Load'), '280');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(
      within(day).getByRole('button', {
        name: 'Week 2: Squat, 5 × 4 @ 280, +10 on the week before. Edit',
      }),
    ).toBeVisible();

    await allSaved();
    const days = (saved(calls).at(-1) as { data: { days: { week: number; items: unknown[] }[] } })
      .data.days;
    expect(days.find((d) => d.week === 2)?.items[0]).toMatchObject({
      id: 'rx2',
      sets: 5,
      load: { kind: 'weight', weight: { value: 280, unit: 'lb' } },
    });
    expect(days.find((d) => d.week === 1)?.items[0]).toMatchObject({ id: 'rx1', sets: 3 });

    unmount();
    render(<App />);
    expect(await screen.findByRole('radio', { name: 'Weeks side by side' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('adds to and removes from one week only', async () => {
    const calls = stubApi(twoWeeks);
    window.history.pushState({}, '', '/plan/b3?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: 'Weeks side by side' }));
    await user.click(screen.getByRole('button', { name: 'Add an exercise to week 1 day 1' }));
    await user.selectOptions(screen.getByLabelText('Exercise'), 'sq');
    await user.type(screen.getByLabelText('Load'), '200');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('button', { name: 'Week 1: Squat, 3 × 5 @ 200. Edit' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: /^Week 2: Squat/ }));
    await user.click(screen.getByRole('button', { name: 'Remove from week 2' }));
    expect(screen.queryByRole('button', { name: /^Week 2: Squat/ })).not.toBeInTheDocument();

    await allSaved();
    const days = (saved(calls).at(-1) as { data: { days: { week: number; items: unknown[] }[] } })
      .data.days;
    expect(days.find((d) => d.week === 1)?.items).toHaveLength(2);
    expect(days.find((d) => d.week === 2)?.items).toHaveLength(0);
  });
});

describe('Block dates', () => {
  it('moves a day’s date and adds a missing day from the grid, and edits the start date', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    const start = await screen.findByLabelText('Start date');
    expect(start).toHaveValue('2026-11-02');
    fireEvent.change(start, { target: { value: '2026-11-09' } });

    await user.click(screen.getByRole('radio', { name: 'Weeks side by side' }));
    const date = screen.getByLabelText('Date of week 1 day 1');
    fireEvent.change(date, { target: { value: '2026-11-12' } });
    await user.click(screen.getByRole('button', { name: 'Add day 1 to week 2' }));
    expect(screen.getByLabelText('Date of week 2 day 1')).toHaveValue('2026-11-19');

    await allSaved();
    const data = (
      saved(calls).at(-1) as {
        data: { startDate: string; days: { week: number; day: number; date: string }[] };
      }
    ).data;
    expect(data.startDate).toBe('2026-11-09');
    expect(data.days.map((d) => [d.week, d.day, d.date])).toEqual([
      [1, 1, '2026-11-12'],
      [2, 1, '2026-11-19'],
    ]);
  });
});

describe('Block editor safeguards', () => {
  /** Another phone renames the block just before this one's first save. */
  const renamedElsewhere = (b: Record<string, unknown>) => {
    const b2 = (b['blocks'] as { id: string; data: { name: string } }[]).find((x) => x.id === 'b2');
    if (b2) b2.data = { ...b2.data, name: 'Renamed elsewhere' };
  };
  const fiveSets = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const sets = screen.getByLabelText('Sets');
    await user.clear(sets);
    await user.type(sets, '5');
    await user.click(screen.getByRole('button', { name: 'Done' }));
  };

  it('keeps this device’s changes when the block changed elsewhere, and asks which to keep', async () => {
    const calls = stubApi(base, [], [], [], renamedElsewhere);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    const user = userEvent.setup();
    await fiveSets(user);
    const mine = await screen.findByRole('button', { name: 'Keep mine' }, { timeout: 4000 });
    expect(saved(calls)[0]).toMatchObject({ id: 'b2', expected: { name: 'Mesocycle 4' } });
    expect(screen.getByText('5 × 4 @ 270 lb')).toBeVisible();
    await expectNoAxeViolations(container);
    // Nothing is sent again until one is chosen.
    expect(saved(calls)).toHaveLength(1);

    await user.click(mine);
    await allSaved();
    expect(saved(calls).at(-1)).toMatchObject({
      expected: { name: 'Renamed elsewhere' },
      data: { name: 'Mesocycle 4', days: [{ items: [{ sets: 5 }] }] },
    });
  });

  it('can take the other device’s version instead', async () => {
    const calls = stubApi(base, [], [], [], renamedElsewhere);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await fiveSets(user);
    await user.click(
      await screen.findByRole('button', { name: 'Use the other version' }, { timeout: 4000 }),
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Renamed elsewhere' })).toBeVisible();
    expect(screen.getByText('3 × 4 @ 270 lb')).toBeVisible();
    expect(screen.getByText('All changes saved')).toBeVisible();
    expect(saved(calls)).toHaveLength(1);
  });

  it('moves to a week that exists when the other version is shorter', async () => {
    stubApi(base, [], [], [], (b) => {
      const b2 = (b['blocks'] as { id: string; data: { weeks: number } }[]).find(
        (x) => x.id === 'b2',
      );
      if (b2) b2.data = { ...b2.data, weeks: 1 };
    });
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Week 2' }));
    await user.click(screen.getByRole('button', { name: 'Add a day to week 2' }));
    await user.click(
      await screen.findByRole('button', { name: 'Use the other version' }, { timeout: 4000 }),
    );
    expect(screen.getByRole('button', { name: 'Week 1' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Add a day to week 1' })).toBeVisible();
  });

  it('saves changes made just before leaving the editor', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await fiveSets(user);
    await user.click(screen.getByRole('link', { name: 'All blocks' }));
    await waitFor(() => {
      expect(saved(calls).at(-1)).toMatchObject({ data: { days: [{ items: [{ sets: 5 }] }] } });
    });
    expect(saved(calls)).toHaveLength(1);
  });

  it('keeps changes on the device with no signal, and saves them on coming back', async () => {
    const calls = stubApi(base);
    const online = globalThis.fetch;
    let signal = false;
    vi.stubGlobal('fetch', (path: string, init?: RequestInit) =>
      path === '/api/edit/save' && !signal
        ? Promise.reject(new TypeError('Failed to fetch'))
        : online(path, init),
    );
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const first = render(<App />);
    const user = userEvent.setup();
    await fiveSets(user);
    expect(
      await screen.findByText(/^Not saved yet: no connection/, undefined, { timeout: 4000 }),
    ).toBeVisible();
    expect(saved(calls)).toHaveLength(0);
    // The app is closed, then opened again: the list and the block say so, and Edit has the changes.
    first.unmount();
    window.history.pushState({}, '', '/plan');
    render(<App />);
    const listed = await screen.findByRole('link', { name: /Mesocycle 4.*Changes not saved yet/ });
    expect(screen.getAllByText('Changes not saved yet')).toHaveLength(1);
    await user.click(listed);
    expect(await screen.findByText(/latest changes on this device aren’t saved yet/)).toBeVisible();
    signal = true;
    await user.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(screen.getByText('5 × 4 @ 270 lb')).toBeVisible();
    await allSaved();
    expect(saved(calls).at(-1)).toMatchObject({ data: { days: [{ items: [{ sets: 5 }] }] } });
    expect(Object.keys(window.localStorage).filter((k) => k.startsWith('block-draft:'))).toEqual(
      [],
    );
  });

  it('leaving and coming straight back on a slow connection is not a change elsewhere', async () => {
    const calls = stubApi(base);
    const online = globalThis.fetch;
    let first = true;
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (path === '/api/edit/save' && first) {
        first = false;
        await new Promise((r) => setTimeout(r, 1500));
      }
      return online(path, init);
    });
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await fiveSets(user);
    await user.click(screen.getByRole('radio', { name: 'Days' }));
    await user.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(screen.getByText('5 × 4 @ 270 lb')).toBeVisible();
    await user.type(screen.getByLabelText('Name'), '!');
    await waitFor(
      () => {
        expect(saved(calls).at(-1)).toMatchObject({
          expected: { days: [{ items: [{ sets: 5 }] }] },
          data: { name: 'Mesocycle 4!', days: [{ items: [{ sets: 5 }] }] },
        });
      },
      { timeout: 4000 },
    );
    expect(screen.queryByRole('button', { name: 'Keep mine' })).toBeNull();
    await allSaved();
    expect(saved(calls)).toHaveLength(2);
  }, 15_000);

  it('knows its own queued save after leaving mid-save, coming back and editing on', async () => {
    const calls = stubApi(base);
    const online = globalThis.fetch;
    let first = true;
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      const reply = online(path, init);
      if (path === '/api/edit/save' && first) {
        first = false;
        await new Promise((r) => setTimeout(r, 1500));
      }
      return reply;
    });
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await fiveSets(user);
    await waitFor(
      () => {
        expect(saved(calls)).toHaveLength(1);
      },
      { timeout: 3000 },
    );
    // Changed again while the first save is under way, so leaving queues a second one.
    await user.type(screen.getByLabelText('Name'), '!');
    await user.click(screen.getByRole('radio', { name: 'Days' }));
    await user.click(screen.getByRole('radio', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Name'), '?');
    await waitFor(
      () => {
        expect(saved(calls).at(-1)).toMatchObject({
          expected: { name: 'Mesocycle 4!' },
          data: { name: 'Mesocycle 4!?', days: [{ items: [{ sets: 5 }] }] },
        });
      },
      { timeout: 5000 },
    );
    await allSaved();
    expect(screen.queryByRole('button', { name: 'Keep mine' })).toBeNull();
    expect(saved(calls)).toHaveLength(3);
  }, 15_000);

  it('says so when a save is refused and the latest block can’t be loaded', async () => {
    stubApi(base, [], [], [], () => undefined);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    await fiveSets(userEvent.setup());
    expect(
      await screen.findByText(/^Not saved: This was changed/, undefined, { timeout: 4000 }),
    ).toBeVisible();
  });

  it('undoes one change at a time, a typed name as one change, and saves that too', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Name'), ' again');
    await user.click(screen.getByRole('button', { name: 'Remove day' }));
    expect(screen.getByText('No days in week 1 yet.')).toBeVisible();
    await allSaved();

    const undo = screen.getByRole('button', { name: 'Undo' });
    await user.click(undo);
    expect(screen.getByText('3 × 4 @ 270 lb')).toBeVisible();
    expect(screen.getByLabelText('Name')).toHaveValue('Mesocycle 4 again');
    await user.click(undo);
    expect(screen.getByLabelText('Name')).toHaveValue('Mesocycle 4');
    expect(undo).toBeDisabled();
    await allSaved();
    expect(saved(calls).at(-1)).toMatchObject({
      data: { name: 'Mesocycle 4', days: [{ day: 1 }] },
    });
  });

  it('says why a block without a name isn’t saved, and saves once it has one', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    const name = await screen.findByLabelText('Name');
    await user.clear(name);
    expect(screen.getByText('Not saved yet. Give the block a name.')).toBeVisible();
    await user.type(name, 'Peak');
    await allSaved();
    expect(saved(calls).at(-1)).toMatchObject({ data: { name: 'Peak' } });
  });

  it('deletes a block without saving it again on the way out', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await fiveSets(user);
    await user.click(screen.getByRole('button', { name: 'Delete block' }));
    await user.click(screen.getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/plan');
    });
    const paths = calls.map((c) => c.path);
    expect(paths.slice(paths.indexOf('/api/edit/delete'))).not.toContain('/api/edit/save');
    expect(window.localStorage.getItem('block-draft:b2')).toBeNull();
  });

  it('won’t add an exercise with a backwards RPE range, and says an open one isn’t saved', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    expect(screen.getByText('Finish the open exercise to save it.')).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Exercise'), 'sq');
    await user.selectOptions(screen.getByLabelText('Load as'), 'open');
    await user.selectOptions(screen.getByLabelText('RPE from'), '7');
    await user.selectOptions(screen.getByLabelText('RPE to'), '6');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('“RPE to” can’t be lower than “RPE from”.')).toBeVisible();
    await user.selectOptions(screen.getByLabelText('RPE to'), '8');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await allSaved();
    expect(saved(calls)).toHaveLength(1);
  });

  it('accepts a planned load of 0 (bodyweight only)', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add exercise' }));
    await user.selectOptions(screen.getByLabelText('Exercise'), 'sq');
    await user.type(screen.getByLabelText('Load'), '0');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await allSaved();
    const items = (
      saved(calls).at(-1) as { data: { days: { items: Record<string, unknown>[] }[] } }
    ).data.days[0]?.items;
    expect(items?.[1]).toMatchObject({
      load: { kind: 'weight', weight: { value: 0, unit: 'lb' } },
    });
  });

  it('removes a week, but not one at or before a logged week', async () => {
    const calls = stubApi(base, [
      {
        id: 's1',
        data: {
          athleteId: 'a1',
          date: '2026-11-02',
          planned: { blockId: 'b2', week: 1, day: 1 },
          type: 'normal',
          entries: [],
          createdAt: '2026-11-02T20:00:00.000Z',
        },
      },
    ]);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    const user = userEvent.setup();
    expect(await screen.findByRole('button', { name: 'Remove week 1' })).toBeDisabled();
    expect(screen.getByText(/Week 1 can’t be removed/)).toBeVisible();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('button', { name: 'Week 2' }));
    await user.click(screen.getByRole('button', { name: 'Remove week 2' }));
    expect(screen.queryByRole('button', { name: 'Week 2' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Week 1' })).toHaveAttribute('aria-pressed', 'true');
    // The only week left is never removable.
    expect(screen.queryByRole('button', { name: /Remove week/ })).not.toBeInTheDocument();
    await allSaved();
    expect(saved(calls).at(-1)).toMatchObject({
      kind: 'block',
      id: 'b2',
      data: { weeks: 1, days: [{ week: 1, day: 1 }] },
    });
  });

  it('moves exercises up and down in a day, and swaps a week’s days unless one is logged', async () => {
    const two = {
      ...base,
      exercises: [...base.exercises, { id: 'bp', data: { ...exercise('Bench'), lift: 'bench' } }],
      blocks: [
        {
          id: 'b2',
          data: {
            ...block('Mesocycle 4', '2026-11-02', 'active'),
            daysPerWeek: 3,
            days: [
              {
                week: 1,
                day: 1,
                date: '2026-11-02',
                items: [rx, { ...rx, id: 'rx2', exerciseId: 'bp' }],
              },
              {
                week: 1,
                day: 2,
                date: '2026-11-04',
                items: [{ ...rx, id: 'rx3', exerciseId: 'bp' }],
              },
              { week: 1, day: 3, date: '2026-11-06', items: [] },
            ],
          },
        },
      ],
    };
    const calls = stubApi(two, [
      {
        id: 's3',
        data: {
          athleteId: 'a1',
          date: '2026-11-06',
          planned: { blockId: 'b2', week: 1, day: 3 },
          type: 'normal',
          entries: [],
          createdAt: '2026-11-06T20:00:00.000Z',
        },
      },
    ]);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Move Squat down' }));
    expect(screen.queryByRole('button', { name: 'Move Squat down' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Move Squat up' })).toBeVisible();

    // Day 3 is logged: day 2 can go up but not down, and day 3 can't move.
    expect(screen.queryByRole('button', { name: 'Move day 1 up' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move day 2 down' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Move day 3/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Move day 2 up' }));
    await expectNoAxeViolations(container);
    await allSaved();
    const days = (
      saved(calls).at(-1) as {
        data: { days: { day: number; date: string; items: { id: string }[] }[] };
      }
    ).data.days;
    expect(days.map((d) => [d.day, d.date, d.items.map((x) => x.id)])).toEqual([
      [1, '2026-11-02', ['rx3']],
      [2, '2026-11-04', ['rx2', 'rx1']],
      [3, '2026-11-06', []],
    ]);
  });

  it('repeats a week right after it, but not when a later week has logged sessions', async () => {
    const logged = (week: number) => ({
      id: `s${String(week)}`,
      data: {
        athleteId: 'a1',
        date: '2026-11-02',
        planned: { blockId: 'b2', week, day: 1 },
        type: 'normal',
        entries: [],
        createdAt: '2026-11-02T20:00:00.000Z',
      },
    });
    const calls = stubApi(base, [logged(1)]);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    const user = userEvent.setup();
    // A session in the week itself doesn't stop a repeat.
    await user.click(await screen.findByRole('button', { name: 'Repeat week 1' }));
    expect(screen.getByRole('button', { name: 'Week 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Week 3' })).toBeVisible();
    await expectNoAxeViolations(container);
    await allSaved();
    const days = (
      saved(calls).at(-1) as { data: { weeks: number; days: Record<string, unknown>[] } }
    ).data;
    expect(days.weeks).toBe(3);
    expect(days.days).toMatchObject([
      { week: 1, day: 1, date: '2026-11-02', items: [{ id: 'rx1', sets: rx.sets }] },
      { week: 2, day: 1, date: '2026-11-09', items: [{ sets: rx.sets, load: rx.load }] },
    ]);
  });

  it('refuses to repeat a week when a later week has a logged session', async () => {
    stubApi(base, [
      {
        id: 's2',
        data: {
          athleteId: 'a1',
          date: '2026-11-09',
          planned: { blockId: 'b2', week: 2, day: 1 },
          type: 'normal',
          entries: [],
          createdAt: '2026-11-09T20:00:00.000Z',
        },
      },
    ]);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Repeat week 1' })).toBeDisabled();
    expect(screen.getByText(/Week 1 can’t be repeated or removed/)).toBeVisible();
  });

  it('shows what was last logged of each exercise while planning the next week', async () => {
    const twoWeeks = {
      ...base,
      blocks: [
        {
          id: 'b2',
          data: {
            ...block('Mesocycle 4', '2026-11-02', 'active'),
            days: [
              { week: 1, day: 1, date: '2026-11-02', items: [rx] },
              { week: 2, day: 1, date: '2026-11-09', items: [{ ...rx, id: 'rx2' }] },
            ],
          },
        },
      ],
    };
    const set = { load: { value: 275, unit: 'lb' }, reps: 4, tag: 'working', made: true };
    stubApi(twoWeeks, [
      {
        id: 's1',
        data: {
          athleteId: 'a1',
          date: '2026-11-02',
          planned: { blockId: 'b2', week: 1, day: 1 },
          type: 'normal',
          entries: [{ exerciseId: 'sq', prescriptionId: 'rx1', sets: [set, set, set] }],
          createdAt: '2026-11-02T20:00:00.000Z',
        },
      },
    ]);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    const user = userEvent.setup();
    // Week 1 has nothing logged before it.
    expect(await screen.findByRole('button', { name: 'Week 1' })).toBeVisible();
    expect(screen.queryByText(/Last logged/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Week 2' }));
    expect(screen.getByText('Last logged, week 1 day 1: 3 × 4 @ 275')).toBeVisible();
    await expectNoAxeViolations(container);
    // Still there while the exercise is being edited.
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Exercise')).toBeVisible();
    expect(screen.getByText('Last logged, week 1 day 1: 3 × 4 @ 275')).toBeVisible();
  });

  it('reads accessories across the weeks in Lifts, every logged set', async () => {
    const pulldown = {
      id: 'lat',
      data: {
        name: 'Lat Pulldown',
        aliases: [],
        role: 'accessory',
        primary: ['lats'],
        secondary: [],
        loadType: 'machine',
        defaultUnit: 'lb',
      },
    };
    const pd = (id: string, value: number) => ({
      id,
      exerciseId: 'lat',
      sets: 3,
      reps: { kind: 'fixed', n: 10 },
      load: { kind: 'weight', weight: { value, unit: 'lb' } },
      tag: 'working',
    });
    const set = (value: number, reps: number) => ({
      load: { value, unit: 'lb' },
      reps,
      tag: 'working',
      made: true,
    });
    stubApi(
      {
        ...base,
        exercises: [...base.exercises, pulldown],
        blocks: [
          {
            id: 'b2',
            data: {
              ...block('Mesocycle 4', '2026-11-02', 'active'),
              days: [
                { week: 1, day: 1, date: '2026-11-02', items: [rx, pd('p1', 100)] },
                {
                  week: 2,
                  day: 1,
                  date: '2026-11-09',
                  items: [{ ...rx, id: 'rx2' }, pd('p2', 115)],
                },
              ],
            },
          },
        ],
      },
      [
        {
          id: 's1',
          data: {
            athleteId: 'a1',
            date: '2026-11-02',
            planned: { blockId: 'b2', week: 1, day: 1 },
            type: 'normal',
            entries: [
              {
                exerciseId: 'lat',
                prescriptionId: 'p1',
                sets: [set(100, 12), set(110, 10), set(120, 8)],
              },
            ],
            createdAt: '2026-11-02T20:00:00.000Z',
          },
        },
      ],
    );
    window.history.pushState({}, '', '/plan/b2?view=lifts');
    const { container } = render(<App />);
    const table = await screen.findByRole('table', { name: 'Day 1 accessories' });
    const row = within(table).getByRole('row', { name: /Lat Pulldown/ });
    expect(row).toHaveTextContent('1 × 12 @ 100');
    expect(row).toHaveTextContent('1 × 10 @ 110');
    expect(row).toHaveTextContent('1 × 8 @ 120');
    // Week 2 isn't logged yet: its plan, in grey.
    expect(row).toHaveTextContent('3 × 10 @ 115');
    await expectNoAxeViolations(container);
  });

  it('asks before deleting, and keeps a logged day', async () => {
    const calls = stubApi(base, [
      {
        id: 's1',
        data: {
          athleteId: 'a1',
          date: '2026-11-02',
          planned: { blockId: 'b2', week: 1, day: 1 },
          type: 'normal',
          entries: [],
          createdAt: '2026-11-02T20:00:00.000Z',
        },
      },
    ]);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Delete block' }));
    expect(screen.getByText(/1 logged session keep their sets/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Remove day' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Week 2' }));
    const to = screen.getByLabelText('To week');
    await user.clear(to);
    await user.type(to, '1');
    expect(screen.getByRole('button', { name: 'Copy to week 1' })).toBeDisabled();
    expect(screen.getByText(/Week 1 has logged sessions/)).toBeVisible();
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(calls.some((c) => c.path === '/api/edit/delete')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Delete block' }));
    await user.click(screen.getByRole('button', { name: 'Delete for good' }));
    expect(calls.find((c) => c.path === '/api/edit/delete')?.body).toEqual({
      kind: 'block',
      id: 'b2',
    });
  });

  it('opens on the Days grid, turns to Lifts, and edits under Edit', async () => {
    const twoWeeks = {
      ...block('Mesocycle 4', '2026-11-02', 'active'),
      days: [
        { week: 1, day: 1, date: '2026-11-02', items: [rx] },
        {
          week: 2,
          day: 1,
          date: '2026-11-09',
          items: [
            { ...rx, id: 'rx2', load: { kind: 'weight', weight: { value: 275, unit: 'lb' } } },
          ],
        },
      ],
    };
    stubApi({ ...base, blocks: [{ id: 'b2', data: twoWeeks }] }, [
      {
        id: 's1',
        data: {
          athleteId: 'a1',
          date: '2026-11-02',
          planned: { blockId: 'b2', week: 1, day: 1 },
          type: 'normal',
          entries: [
            {
              exerciseId: 'sq',
              prescriptionId: 'rx1',
              sets: [1, 2, 3].map(() => ({
                load: { value: 270, unit: 'lb' },
                reps: 4,
                tag: 'working',
                made: true,
              })),
            },
          ],
          createdAt: '2026-11-02T20:00:00.000Z',
        },
      },
    ]);
    window.history.pushState({}, '', '/plan/b2');
    const { container } = render(<App />);
    const user = userEvent.setup();
    const day1 = await screen.findByRole('link', {
      name: /^Week 1 day 1, .*logged: Squat 3 × 4 @ 270$/,
    });
    expect(day1).toHaveAttribute('href', '/today?day=2026-11-02');
    expect(
      screen.getByRole('link', { name: /^Week 2 day 1, .*: Squat 3 × 4 @ 275$/ }),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('radio', { name: 'Lifts' }));
    const table = screen.getByRole('table', { name: 'Back-offs and variations' });
    const row = within(table).getByRole('row', { name: /Squat/ });
    expect(row).toHaveTextContent('270');
    expect(row).toHaveTextContent('3 × 4');
    expect(row).toHaveTextContent('+5');
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('radio', { name: 'Edit' }));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeVisible();
  });

  it('opens a logged day’s sets, or logs an unlogged day, from the plan', async () => {
    const twoWeeks = {
      ...block('Mesocycle 4', '2026-11-02', 'active'),
      days: [
        { week: 1, day: 1, date: '2026-11-02', items: [rx] },
        { week: 2, day: 1, date: '2026-11-09', items: [{ ...rx, id: 'rx2' }] },
      ],
    };
    stubApi({ ...base, blocks: [{ id: 'b2', data: twoWeeks }] }, [
      {
        id: 's1',
        data: {
          athleteId: 'a1',
          date: '2026-11-02',
          planned: { blockId: 'b2', week: 1, day: 1 },
          type: 'normal',
          entries: [
            {
              exerciseId: 'sq',
              prescriptionId: 'rx1',
              sets: [{ load: { value: 270, unit: 'lb' }, reps: 4, tag: 'working', made: true }],
            },
          ],
          createdAt: '2026-11-02T20:00:00.000Z',
        },
      },
    ]);
    window.history.pushState({}, '', '/plan/b2?view=edit');
    const { container } = render(<App />);
    const user = userEvent.setup();
    const edit = await screen.findByRole('link', { name: 'Edit day 1’s sets' });
    expect(edit).toHaveAttribute('href', '/log?session=s1');
    expect(screen.queryByRole('link', { name: 'Log day 1' })).not.toBeInTheDocument();
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole('button', { name: 'Week 2' }));
    expect(screen.getByRole('link', { name: 'Log day 1' })).toHaveAttribute(
      'href',
      '/log?date=2026-11-09&block=b2&week=2&day=1',
    );

    // Log starts from the saved plan: no link for the moment a change takes to save.
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.queryByRole('link', { name: 'Log day 1' })).not.toBeInTheDocument();
    expect(screen.getByText('You can log this day once the plan is saved.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Undo' }));

    await user.click(screen.getByRole('button', { name: 'Week 1' }));
    await user.click(screen.getByRole('link', { name: 'Edit day 1’s sets' }));
    // Log opens the session; a finished set reopens to take its rep time.
    await user.click(await screen.findByRole('button', { name: 'Edit set 1' }));
    expect(screen.getByLabelText('Rep time (s)')).toBeVisible();
  });
});

describe('More → Targets', () => {
  it('saves targets from today, refusing a half-filled range', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/more');
    const { container } = render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Set targets' }));
    const protein = screen.getByRole('group', { name: 'Protein (g)' });
    await user.type(within(protein).getByLabelText('From'), '180');
    await user.click(screen.getByRole('button', { name: 'Save targets' }));
    expect(screen.getByText(/Protein \(g\): fill in both ends/)).toBeVisible();
    await user.type(within(protein).getByLabelText('To'), '220');
    await user.type(screen.getByLabelText('Steps, at least'), '10000');
    await user.click(screen.getByLabelText('Incline walk each day'));
    await user.type(screen.getByLabelText('Incline walk, minutes a week'), '150');
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole('button', { name: 'Save targets' }));
    expect(saved(calls)).toEqual([
      {
        kind: 'target',
        data: {
          athleteId: 'a1',
          effectiveFrom: today,
          protein: { min: 180, max: 220 },
          steps: { min: 10000 },
          inclineWalk: true,
          inclineWalkWeekMinutes: 150,
        },
      },
    ]);
    expect(await screen.findByText(/150 min incline walk a week/)).toBeVisible();
  });

  it('updates today’s record instead of adding a second one', async () => {
    const calls = stubApi({
      ...base,
      targets: [
        { id: 't1', data: { athleteId: 'a1', effectiveFrom: today, steps: { min: 8000 } } },
      ],
    });
    window.history.pushState({}, '', '/more');
    render(<App />);
    expect(await screen.findByText(/8,000\+ steps/)).toBeVisible();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Change targets' }));
    const steps = screen.getByLabelText('Steps, at least');
    await user.clear(steps);
    await user.type(steps, '9000');
    await user.click(screen.getByRole('button', { name: 'Save targets' }));
    expect(saved(calls)[0]).toMatchObject({
      kind: 'target',
      id: 't1',
      data: { steps: { min: 9000 } },
    });
  });
});

describe('More → Workout reminders', () => {
  it('turns a person’s reminders on and off, and says what this phone needs', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/more');
    const { container } = render(<App />);
    const section = await screen.findByRole('region', { name: 'Workout reminders' });
    const user = userEvent.setup();
    await user.click(within(section).getByRole('radio', { name: 'On' }));
    expect(saved(calls).at(-1)).toMatchObject({
      kind: 'athlete',
      id: 'a1',
      data: { name: 'Raymond', reminders: true },
    });
    // No push key from the server yet; then this test browser has no push support.
    expect(
      await within(section).findByText('Reminders aren’t set up on the server yet.'),
    ).toBeVisible();
    await expectNoAxeViolations(container);
    await user.click(within(section).getByRole('radio', { name: 'Off' }));
    expect(saved(calls).at(-1)).toMatchObject({ data: { reminders: false } });
  });

  it('tells a browser without notifications so, once the server is set up', async () => {
    const on = {
      ...base,
      athletes: [{ id: 'a1', data: { ...base.athletes[0]?.data, reminders: true } }],
      push: { publicKey: 'B'.repeat(87) },
    };
    stubApi(on);
    window.history.pushState({}, '', '/more');
    render(<App />);
    const section = await screen.findByRole('region', { name: 'Workout reminders' });
    expect(within(section).getByRole('radio', { name: 'On' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(within(section).getByText('This browser can’t show notifications.')).toBeVisible();
  });
});

describe('More → Exercises', () => {
  it('finds by alias, refuses a name already in use, and adds an exercise', async () => {
    const calls = stubApi(base);
    window.history.pushState({}, '', '/more');
    const { container } = render(<App />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Find an exercise'), 'comp');
    expect(screen.getByRole('button', { name: 'Edit Squat' })).toBeVisible();

    const section = screen.getByRole('region', { name: 'Exercises' });
    await user.click(within(section).getByRole('button', { name: 'Add exercise' }));
    await user.type(within(section).getByLabelText('Name'), 'Comp squats');
    await user.click(within(section).getByRole('button', { name: 'Add exercise' }));
    expect(within(section).getByRole('alert')).toHaveTextContent('already means Squat');

    const name = within(section).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Leg Press');
    await user.type(within(section).getByLabelText('Other names'), 'LP, leg press machine');
    await user.selectOptions(within(section).getByLabelText('Loaded with'), 'machine');
    const main = within(section).getByRole('group', { name: /Main muscles/ });
    await user.click(within(main).getByLabelText('Quads'));
    await expectNoAxeViolations(container);
    await user.click(within(section).getByRole('button', { name: 'Add exercise' }));
    expect(saved(calls)).toEqual([
      {
        kind: 'exercise',
        data: {
          name: 'Leg Press',
          aliases: ['LP', 'leg press machine'],
          role: 'accessory',
          primary: ['quads'],
          secondary: [],
          loadType: 'machine',
          defaultUnit: 'lb',
        },
      },
    ]);
  });

  it('merges an exercise logged under two names into the other, after asking', async () => {
    const calls = stubApi({
      ...base,
      exercises: [
        ...base.exercises,
        {
          id: 'ext',
          data: { ...exercise('One Arm Tricep Extension'), role: 'accessory', lift: undefined },
        },
        {
          id: 'push',
          data: { ...exercise('One Arm Tricep Pushdown'), role: 'accessory', lift: undefined },
        },
      ],
    });
    window.history.pushState({}, '', '/more');
    const { container } = render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit One Arm Tricep Extension' }));
    const section = screen.getByRole('region', { name: 'Exercises' });
    const into = within(section).getByLabelText('Merge into another exercise');
    // Not itself.
    expect(within(into).queryByRole('option', { name: 'One Arm Tricep Extension' })).toBeNull();
    await user.selectOptions(into, 'One Arm Tricep Pushdown');
    await user.click(within(section).getByRole('button', { name: 'Merge' }));
    expect(
      within(section).getByText(/Move every logged set and plan line of One Arm Tricep Extension/),
    ).toBeVisible();
    await expectNoAxeViolations(container);

    // Keep both asks nothing of the server.
    await user.click(within(section).getByRole('button', { name: 'Keep both' }));
    expect(calls.some((c) => c.path === '/api/edit/merge-exercise')).toBe(false);

    await user.click(within(section).getByRole('button', { name: 'Merge' }));
    await user.click(within(section).getByRole('button', { name: 'Merge' }));
    expect(calls.find((c) => c.path === '/api/edit/merge-exercise')?.body).toEqual({
      from: 'ext',
      into: 'push',
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Edit One Arm Tricep Extension' })).toBeNull();
    });
    expect(screen.getByRole('button', { name: 'Edit One Arm Tricep Pushdown' })).toBeVisible();
  });
});

describe('App health', () => {
  it('nudges on Today without a recent backup, and lists server problems on More', async () => {
    stubApi({
      ...base,
      status: {
        lastBackupAt: '2026-11-10T15:00:00.000Z',
        problems: [
          { route: 'edit', method: 'POST', error: 'TypeError', at: '2026-11-25T19:04:00.000Z' },
        ],
      },
    });
    window.history.pushState({}, '', '/');
    const { container } = render(<App />);
    const health = await screen.findByRole('region', { name: 'App health' });
    expect(within(health).getByText(/Last backup was \d+ days ago/)).toBeVisible();
    expect(within(health).getByText(/server hit a problem/)).toBeVisible();
    await expectNoAxeViolations(container);

    const user = userEvent.setup();
    await user.click(within(health).getByRole('link', { name: 'See More' }));
    expect(await screen.findByText(/Last backup downloaded \d+ days ago/)).toBeVisible();
    expect(screen.getByText('Nov 25, 2:04 PM: edit (POST), TypeError')).toBeVisible();
  });

  it('says nothing on Today after a backup today and no problems', async () => {
    stubApi({ ...base, status: { lastBackupAt: new Date().toISOString(), problems: [] } });
    window.history.pushState({}, '', '/');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'App health' })).not.toBeInTheDocument();
  });
});
