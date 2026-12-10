/** The block-sheet walker on a synthetic sheet laid out like the coach's (no real data). */
import { describe, expect, it } from 'vitest';
import { importBlockSheet } from './blockSheet.js';
import { ImportContext } from './context.js';
import { makeXlsx, serialOf } from './testXlsx.js';
import { readWorkbook } from './xlsx.js';

const header = (row: number, col = 'B') => {
  const cols = col === 'B' ? ['B', 'C', 'D', 'E'] : ['H', 'I', 'J', 'K'];
  return Object.fromEntries(
    ['Weight', 'Sets', 'Reps', 'RPE or Velocity'].map((h, i) => [
      `${cols[i] ?? ''}${String(row)}`,
      h,
    ]),
  );
};

const book = makeXlsx({
  'Mesocycle 9': {
    // Week 1, day 1 (past)
    A1: { date: serialOf('2026-11-02') },
    ...header(2),
    A3: 'Bench',
    B3: '200, 210, 220',
    C3: 1,
    D3: 1,
    E3: '0.9s, 1.0s, 1.3s',
    A4: 'Bench',
    B4: '190',
    C4: 3,
    D4: 3,
    E4: '1.1s, 1.12s, 1.2s',
    A5: 'Tricep Extension',
    B5: 50,
    C5: 1,
    D5: 'AMRAP',
    E5: '14 reps',
    A6: 'Hammer Curls',
    C6: 2,
    D6: 8,
    A7: 'Pull Ups',
    C7: 3,
    D7: '4,4,3.5',
    // Week 2, day 1 (future)
    G1: { date: serialOf('2026-12-07') },
    ...header(2, 'H'),
    G3: 'Bench',
    H3: '230',
    I3: 1,
    J3: 1,
    // A note with no date above it
    S2: 'Future Template:',
    // A day row that is only a name: kept as a note, never a new exercise
    A8: 'superset the curls',
  },
});

describe('importBlockSheet', () => {
  const ctx = new ImportContext('2026-11-26', 'lb');
  const [sheet] = readWorkbook(book);
  if (!sheet) throw new Error('setup');
  const result = importBlockSheet(ctx, 'log.xlsx', sheet, '2026-11-26T12:00:00Z');

  it('makes a block with weeks from the columns and a status from the dates', () => {
    expect(result.block?.data).toMatchObject({
      name: 'Mesocycle 9',
      type: 'strength',
      startDate: '2026-11-02',
      weeks: 2,
      daysPerWeek: 1,
      status: 'active',
      goal: 'Future Template:',
    });
    expect(result.block?.data.days.map((d) => [d.week, d.day, d.date])).toEqual([
      [1, 1, '2026-11-02'],
      [2, 1, '2026-12-07'],
    ]);
  });

  it('logs past days only, linked to their planned day', () => {
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]?.data).toMatchObject({
      date: '2026-11-02',
      planned: { week: 1, day: 1 },
      type: 'normal',
    });
  });

  it('turns a ramp of singles into one set per load, the last one the top set, with its times', () => {
    const ramp = result.sessions[0]?.data.entries[0]?.sets;
    expect(ramp?.map((s) => [s.load?.value, s.reps, s.tag, s.repTime])).toEqual([
      [200, 1, 'working', 0.9],
      [210, 1, 'working', 1.0],
      [220, 1, 'top', 1.3],
    ]);
  });

  it('logs back-off sets with their rep times', () => {
    const backoff = result.sessions[0]?.data.entries[1]?.sets;
    expect(backoff?.map((s) => [s.load?.value, s.reps, s.repTime])).toEqual([
      [190, 3, 1.1],
      [190, 3, 1.12],
      [190, 3, 1.2],
    ]);
  });

  it('takes an AMRAP result from the effort column', () => {
    expect(result.sessions[0]?.data.entries[2]?.sets).toEqual([
      { load: { value: 50, unit: 'lb' }, reps: 14, tag: 'working', made: true },
    ]);
  });

  it('logs bodyweight pull-ups without a load, and plans a blank-weight row without logging it', () => {
    const exercises = [...ctx.exercises.values()].map((e) => e.data.name);
    expect(exercises).toContain('Pull Up');
    const pullUps = result.sessions[0]?.data.entries.find(
      (e) => e.exerciseId === ctx.exercises.get('Pull Up')?.id,
    );
    expect(pullUps?.sets.map((s) => [s.load, s.reps])).toEqual([
      [null, 4],
      [null, 4],
      [null, 3],
    ]);
    const curls = ctx.reports.find((r) => r.text.startsWith('Hammer Curls'));
    expect(curls?.status).toBe('guessed');
    expect(curls?.reasons.join(' ')).toMatch(/planned only/);
  });

  it('plans future rows without logging them', () => {
    const week2 = result.block?.data.days[1]?.items[0];
    expect(week2).toMatchObject({
      sets: 1,
      reps: { kind: 'fixed', n: 1 },
      load: { kind: 'weight', weight: { value: 230, unit: 'lb' } },
    });
  });

  it('reports every row, with notes kept as notes', () => {
    expect(ctx.reports.find((r) => r.text === 'Future Template:')?.status).toBe('note');
    expect(ctx.reports.find((r) => r.text === 'superset the curls')?.status).toBe('note');
    expect([...ctx.exercises.keys()]).not.toContain('superset the curls');
    expect(ctx.reports.filter((r) => r.status === 'unplaced')).toEqual([]);
  });
});

describe('meet day and max-out sheets', () => {
  const sheetBook = makeXlsx({
    'Peak Cycle 9': {
      A1: { date: serialOf('2026-09-14') },
      ...header(2),
      A3: 'Squat',
      B3: '300',
      C3: 1,
      D3: 1,
      A11: '9/19 MEET DAY',
      A12: 'Squat:',
      A13: '150kg',
      B13: 'Pass',
      A14: '160kg',
      B14: 'Fail',
    },
    'Max Out': {
      A1: { date: serialOf('2026-11-20') },
      B2: 'Weight(kg)',
      A3: 'Squat LWU',
      B3: 150,
      C3: 1,
      D3: 1,
      A4: 'Squat',
      B4: 160,
      C4: 1,
      D4: 1,
    },
  });
  const ctx = new ImportContext('2026-11-26', 'lb');
  const [peak, max] = readWorkbook(sheetBook);
  if (!peak || !max) throw new Error('setup');

  it('turns a meet day into a meet and a meet session of kg attempts', () => {
    const r = importBlockSheet(ctx, 'plan.xlsx', peak, '2026-11-26T12:00:00Z');
    expect(r.meets[0]?.data).toMatchObject({ date: '2026-09-19', name: 'Meet' });
    expect(r.block?.data.meetId).toBe(r.meets[0]?.id);
    const meet = r.sessions.find((s) => s.data.type === 'meet');
    expect(meet?.data.entries[0]?.sets).toEqual([
      { load: { value: 150, unit: 'kg' }, reps: 1, tag: 'attempt', made: true },
      { load: { value: 160, unit: 'kg' }, reps: 0, tag: 'attempt', made: false },
    ]);
  });

  it('reads a Weight(kg) header as kg, LWU as the last warm-up and the singles after it as attempts', () => {
    const r = importBlockSheet(ctx, 'log.xlsx', max, '2026-11-26T12:00:00Z');
    expect(r.block?.data.type).toBe('max-test');
    const session = r.sessions[0]?.data;
    expect(session?.type).toBe('max-test');
    expect(session?.entries.map((e) => e.sets[0]?.tag)).toEqual(['last-warm-up', 'attempt']);
    expect(session?.entries[1]?.sets[0]?.load).toEqual({ value: 160, unit: 'kg' });
  });

  it('gives the same ids on every run, so a corrected file replaces rather than duplicates', () => {
    const again = importBlockSheet(new ImportContext('2026-11-26', 'lb'), 'log.xlsx', max, 'x');
    const first = importBlockSheet(new ImportContext('2026-11-26', 'lb'), 'log.xlsx', max, 'x');
    expect(again.block?.id).toBe(first.block?.id);
    expect(again.sessions.map((s) => s.id)).toEqual(first.sessions.map((s) => s.id));
  });
});
