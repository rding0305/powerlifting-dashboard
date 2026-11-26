import { describe, expect, it } from 'vitest';
import {
  reportContentSchema,
  reportProblems,
  unknownExercises,
  unverifiedNumbers,
  type FactsCore,
  type ReportContent,
} from './reports.js';

const content = (over: Record<string, unknown> = {}): ReportContent =>
  reportContentSchema.parse({
    kind: 'weekly',
    title: 'Week of November 16',
    headline: 'Squat moved well.',
    summary: 'Three doubles at 315 lb, then a top single.',
    sections: [],
    steps: [],
    askAbout: [],
    ...over,
  });

const facts: FactsCore = {
  kind: 'weekly',
  athlete: { id: 'a1' },
  period: { from: '2026-11-16', to: '2026-11-22' },
  generatedAt: '2026-11-26T17:00:00.000Z',
  today: '2026-11-26',
  log: [{ setId: 's1.0.1', quote: '2026-11-16 Squat: 315 lb × 2 @ RPE 6 (working)' }],
  nextWeek: { blockId: 'b1', week: 4 },
  e1rm: { squat: { thisWeek: { value: 395.9 } } },
  intensity: [{ pctOfE1rm: 79.6, guidePct: 76 }],
  blockId: 'b123456789',
};

const edit = {
  op: 'edit',
  id: 'more-sets',
  why: 'Room to add a set.',
  blockId: 'b1',
  prescriptionId: 'p41',
};

describe('reportContentSchema', () => {
  it('caps a weekly report at 4 steps and keeps settings changes for block reports', () => {
    const steps = Array.from({ length: 5 }, (_, i) => ({ id: `s${String(i)}`, text: 'Do it.' }));
    expect(() => content({ steps })).toThrow(/at most 4 steps/);
    expect(content({ kind: 'block', steps }).steps).toHaveLength(5);
    const settings = { op: 'settings', id: 'rename', why: 'Clearer.', blockId: 'b2', name: 'X' };
    expect(() => content({ changes: [settings] })).toThrow(/block report/);
  });

  it('refuses duplicate step, question and change ids', () => {
    expect(() =>
      content({
        steps: [
          { id: 'a', text: 'One.' },
          { id: 'a', text: 'Two.' },
        ],
      }),
    ).toThrow(/unique/);
    expect(() => content({ changes: [edit, edit] })).toThrow(/unique/);
  });
});

describe('unverifiedNumbers', () => {
  it('accepts numbers in the facts (rounded too), small counts and the changes’ own values', () => {
    const c = content({
      summary: 'Best estimate 395.9 lb (396), doubles at 79.6% against a 76% guide, 3 sets.',
      changes: [
        {
          ...edit,
          sets: 5,
          load: { kind: 'weight', weight: { value: 320, unit: 'lb' } },
          why: 'Go to 5 sets at 320 lb.',
        },
      ],
    });
    expect(unverifiedNumbers(c, facts)).toEqual([]);
  });

  it('lists numbers that aren’t in the facts, and never trusts digits inside ids', () => {
    const c = content({ summary: 'An estimate of 410 lb, and 123456789 in an id.' });
    expect(unverifiedNumbers(c, facts)).toEqual(['410', '123456789']);
  });
});

describe('reportProblems', () => {
  it('refuses questions about sets not in the log and changes outside next week', () => {
    const c = content({
      askAbout: [{ setId: 's9.0.0', question: 'What happened?' }],
      changes: [
        { ...edit, blockId: 'other' },
        {
          op: 'add',
          id: 'single',
          why: 'A heavy single.',
          blockId: 'b1',
          week: 3,
          day: 1,
          exercise: 'Squat',
          sets: 1,
          reps: { kind: 'fixed', n: 1 },
          load: { kind: 'open' },
        },
      ],
    });
    expect(reportProblems(c, facts)).toEqual([
      'Set s9.0.0 isn’t in the facts’ log.',
      'Change more-sets points at another block.',
      'Change single adds to a week other than next week.',
    ]);
  });

  it('refuses changes when nothing is planned, and a report of the wrong kind', () => {
    expect(reportProblems(content({ changes: [edit] }), { ...facts, nextWeek: null })).toEqual([
      'The facts have no next week planned, so there is nothing to change.',
    ]);
    expect(reportProblems(content({ kind: 'block' }), facts)[0]).toMatch(/weekly one/);
  });
});

describe('unknownExercises', () => {
  it('matches names and aliases loosely', () => {
    const c = content({
      changes: [
        {
          op: 'swap',
          id: 'a',
          why: 'w',
          blockId: 'b1',
          prescriptionId: 'p',
          exercise: 'paused squats',
        },
        {
          op: 'swap',
          id: 'b',
          why: 'w',
          blockId: 'b1',
          prescriptionId: 'p',
          exercise: 'Belt squat',
        },
      ],
    });
    expect(unknownExercises(c, [{ name: 'Pause squat', aliases: ['Paused squat'] }])).toEqual([
      'Belt squat',
    ]);
  });
});
