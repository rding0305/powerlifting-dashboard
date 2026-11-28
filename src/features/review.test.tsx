/**
 * Review against a stubbed API: a weekly report with its warnings, steps, a suggested change and
 * a set question; uploading a report; and athlete notes.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app/App';
import { expectNoAxeViolations } from '../test/axe';
import { stubApi } from '../test/stubApi';

const base = {
  athletes: [
    {
      id: 'a1',
      data: { name: 'Raymond', unit: 'lb', timedRep: 'last', archived: false, order: 0 },
    },
  ],
  exercises: [],
  blocks: [],
  meets: [],
  notes: [
    {
      id: 'n1',
      data: { athleteId: 'a1', text: 'Pulls sumo.', createdAt: '2026-10-01T00:00:00.000Z' },
    },
  ],
  targets: [],
};

const content = {
  kind: 'weekly',
  title: 'Week of November 16',
  headline: 'Squat doubles moved fast.',
  summary: 'Three doubles at 315 lb, then a top single at 365 lb.',
  sections: [{ heading: 'Squat', status: 'good', paragraphs: ['Doubles at 79.6% of e1RM.'] }],
  steps: [
    { id: 'log-rpe', text: 'Log RPE on every top single.', why: 'Only 4 of 8 sets had one.' },
    { id: 'walk', text: 'Walk twice more.' },
  ],
  progressed: [],
  stalled: [],
  explanations: [],
  questions: ['Your left knee ached: worth seeing a physio if it keeps up.'],
  sinceLast: [],
  gaps: ['No bodyweight logged.'],
  askAbout: [{ setId: 's1.0.4', question: 'How did the single feel?' }],
  changes: [
    {
      op: 'edit',
      id: 'add-set',
      why: 'RPE stayed low.',
      blockId: 'b1',
      prescriptionId: 'p41',
      sets: 4,
    },
  ],
};

const record = {
  id: 'r1',
  data: {
    athleteId: 'a1',
    content,
    period: { from: '2026-11-16', to: '2026-11-22' },
    unverified: ['410'],
    decisions: { walk: 'notnow' },
    reasons: { walk: 'Exams.' },
    asked: { 's1.0.4': '2026-11-16 Squat: 365 lb × 1 @ RPE 8 (top)' },
    answers: {},
    changeViews: {
      'add-set': {
        where: 'Mesocycle 3, week 4 day 1 (2026-11-23)',
        before: 'Squat 3 × 2 @ 320 lb',
        after: 'Squat 4 × 2 @ 320 lb',
      },
    },
    applied: {},
    createdAt: '2026-11-23T12:00:00.000Z',
  },
};

beforeEach(() => {
  window.localStorage.clear();
  window.history.pushState({}, '', '/review');
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Review', () => {
  it('shows the report, flags unverified numbers, and sends decisions, Apply and answers', async () => {
    const calls = stubApi(base, [], [], [record]);
    const { container } = render(<App />);
    expect(await screen.findByRole('heading', { name: 'Week of November 16' })).toBeVisible();
    expect(screen.getByText(/One number wasn’t found in the facts: 410/)).toBeVisible();
    expect(screen.getByRole('region', { name: 'Squat: Good' })).toBeVisible();
    expect(screen.getByText(': Exams.').parentElement).toHaveTextContent('Not now: Exams.');
    await expectNoAxeViolations(container);

    const user = userEvent.setup();
    const steps = screen.getByRole('region', { name: 'Steps' });
    await user.click(within(steps).getByRole('button', { name: 'Done' }));
    expect(calls.find((c) => c.path === '/api/edit/review')?.body).toEqual({
      reportId: 'r1',
      op: 'decide',
      stepId: 'log-rpe',
      decision: 'done',
    });

    expect(screen.getByText('Squat 3 × 2 @ 320 lb')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(calls.filter((c) => c.path === '/api/edit/review').at(-1)?.body).toEqual({
      reportId: 'r1',
      op: 'apply',
      changeId: 'add-set',
    });

    await user.type(screen.getByLabelText('How did the single feel?'), 'Fast.');
    await user.click(screen.getByRole('button', { name: 'Save answer' }));
    expect(calls.filter((c) => c.path === '/api/edit/review').at(-1)?.body).toEqual({
      reportId: 'r1',
      op: 'answer',
      setId: 's1.0.4',
      answer: 'Fast.',
    });
  });

  it('asks why on Not now', async () => {
    const calls = stubApi(base, [], [], [record]);
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    await user.type(screen.getByLabelText(/Why not now/), 'Knee first.');
    await user.click(screen.getByRole('button', { name: 'Save Not now' }));
    expect(calls.filter((c) => c.path === '/api/edit/review').at(-1)?.body).toEqual({
      reportId: 'r1',
      op: 'decide',
      stepId: 'log-rpe',
      decision: 'notnow',
      reason: 'Knee first.',
    });
  });

  it('shows an older review of the same block as archived and read-only', async () => {
    const block = (id: string, title: string, createdAt: string) => ({
      id,
      data: {
        ...record.data,
        content: { ...content, kind: 'block', title },
        blockId: 'b3',
        period: { from: '2026-11-02', to: '2026-11-27' },
        unverified: [],
        answers: { 's1.0.4': 'Felt fine.' },
        createdAt,
      },
    });
    stubApi(
      base,
      [],
      [],
      [
        block('r3', 'Second review', '2026-11-28T18:00:00.000Z'),
        block('r2', 'First review', '2026-11-27T18:00:00.000Z'),
      ],
    );
    window.history.pushState({}, '', '/review?kind=block');
    const { container } = render(<App />);
    expect(await screen.findByRole('heading', { name: 'Second review' })).toBeVisible();
    expect(screen.queryByText(/Archived/)).toBeNull();
    expect(screen.getByRole('option', { name: /First review.*archived/ })).toBeInTheDocument();

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Which report'), 'r2');
    expect(await screen.findByRole('heading', { name: 'First review' })).toBeVisible();
    expect(
      screen.getByText(/Archived Nov 28: a newer review of this block replaced it/),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'How did the single feel?' })).toBeNull();
    expect(screen.getByText('Felt fine.')).toBeVisible();
    expect(screen.getByText('Not applied')).toBeVisible();
    await expectNoAxeViolations(container);
  });

  it('uploads a report file and says how many numbers were flagged', async () => {
    const calls = stubApi(base);
    const { container } = render(<App />);
    expect(await screen.findByText(/No weekly report for Raymond yet/)).toBeVisible();
    await expectNoAxeViolations(container);
    const facts = {
      kind: 'weekly',
      athlete: { id: 'a1' },
      period: { from: '2026-11-16', to: '2026-11-22' },
      generatedAt: '2026-11-23T12:00:00.000Z',
      today: '2026-11-23',
      log: [{ setId: 's1.0.4', quote: 'q' }],
    };
    const file = new File([JSON.stringify({ report: content, facts })], 'report.json', {
      type: 'application/json',
    });
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText('Report file'), file);
    await user.click(screen.getByRole('button', { name: 'Upload the report' }));
    expect(
      await screen.findByText(/Report saved. One number wasn’t found in the facts/),
    ).toBeVisible();
    const sent = calls.find((c) => c.path === '/api/edit/report')?.body as { athleteId: string };
    expect(sent.athleteId).toBe('a1');
  });

  it('refuses a file that isn’t a report, naming what’s wrong', async () => {
    stubApi(base);
    render(<App />);
    const user = userEvent.setup();
    await user.upload(
      await screen.findByLabelText('Report file'),
      new File(['{"report":{}}'], 'x.json', { type: 'application/json' }),
    );
    await user.click(screen.getByRole('button', { name: 'Upload the report' }));
    expect(await screen.findByText(/isn’t a report in the expected shape/)).toBeVisible();
  });

  it('lists athlete notes and adds one', async () => {
    const calls = stubApi(base);
    render(<App />);
    expect(await screen.findByText('Pulls sumo.')).toBeVisible();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('New note'), 'Long shifts on Thursdays.');
    await user.click(screen.getByRole('button', { name: 'Add note' }));
    expect(calls.find((c) => c.path === '/api/edit/save')?.body).toEqual({
      kind: 'note',
      data: { athleteId: 'a1', text: 'Long shifts on Thursdays.' },
    });
  });
});
