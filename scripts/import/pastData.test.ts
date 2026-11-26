/** Past Data lines, on synthetic text in the same shapes as the coach's sheet. */
import { describe, expect, it } from 'vitest';
import { ImportContext } from './context.js';
import { dateFor, importPastData, parsePastLine, yearRuleFrom } from './pastData.js';
import { makeXlsx, serialOf } from './testXlsx.js';
import { readWorkbook } from './xlsx.js';

const ex = (line: string) => {
  const p = parsePastLine(line);
  if (p.kind !== 'exercise') throw new Error(`not an exercise: ${JSON.stringify(p)}`);
  return p;
};

describe('parsePastLine', () => {
  it('reads "Name load SxR @ RPE n"', () => {
    expect(ex('Squat 190 3x5 @ RPE 5')).toMatchObject({
      name: 'Squat',
      groups: [{ load: 190, reps: [5, 5, 5] }],
      rpe: 5,
    });
  });

  it('reads "Name SxR @ load RPE n" and "Name SxR load"', () => {
    expect(ex('Bench 3x2 @ 180 RPE 7')).toMatchObject({
      groups: [{ load: 180, reps: [2, 2, 2] }],
      rpe: 7,
    });
    expect(ex('Seated Row 3x8 110').groups).toEqual([{ load: 110, reps: [8, 8, 8] }]);
  });

  it('reads names with numbers and spellings from the library', () => {
    expect(ex('30 Degree Dumbbell Incline 45 3x9 RPE 7').name).toBe('30 Degree Dumbbell Incline');
    expect(ex('Wide-Grip Deadlift 2x6 @ 250').name).toBe('Wide-Grip Deadlift');
  });

  it('reads exercises without a load and per-set reps', () => {
    expect(ex('Lat Pulldown 3x11').groups).toEqual([{ load: null, reps: [11, 11, 11] }]);
    expect(ex('Chin-Ups 3x6,6,5').groups).toEqual([{ load: null, reps: [6, 6, 5] }]);
  });

  it('marks a failed last set, in words or in "(FAIL)"', () => {
    expect(ex('Squat 300 1x1 FAIL')).toMatchObject({ missedLast: true, tag: 'top' });
    expect(ex('Chin-Ups 3x6,6,4(FAIL) RPE 8-10')).toMatchObject({ missedLast: true, rpe: 9 });
    expect(ex('Deadlift 470 Fail')).toMatchObject({
      groups: [{ load: 470, reps: [1] }],
      missedLast: true,
    });
  });

  it('reads singles written without 1x1', () => {
    expect(ex('Squat Single 270 RPE 8')).toMatchObject({
      groups: [{ load: 270, reps: [1] }],
      rpe: 8,
      tag: 'top',
    });
    expect(ex('Bench Single @ 200').groups).toEqual([{ load: 200, reps: [1] }]);
    expect(ex('Squat 300 RPE 10').groups).toEqual([{ load: 300, reps: [1] }]);
  });

  it('reads two groups on one line', () => {
    expect(ex('Squat 250 1x2, 220 1x4').groups).toEqual([
      { load: 250, reps: [2] },
      { load: 220, reps: [4, 4, 4, 4].slice(0, 1) },
    ]);
  });

  it('uses the load actually lifted in "did 320"', () => {
    const p = ex('Paused Deadlift 300 2x2 did 320');
    expect(p.groups).toEqual([{ load: 320, reps: [2, 2] }]);
    expect(p.guesses[0]).toMatch(/actually lifted/);
  });

  it('keeps notes in parentheses', () => {
    expect(ex('Bicep Curls 30 3x8 RPE 10 (form break)').notes).toEqual(['form break']);
    expect(ex('Deadlift 2x1@ 370(5 second hold)')).toMatchObject({
      groups: [{ load: 370, reps: [1, 1] }],
      notes: ['5 second hold'],
    });
  });

  it('reads warm-ups and a bonus PR', () => {
    expect(ex('Warm up squat @ 290')).toMatchObject({
      name: 'squat',
      tag: 'last-warm-up',
      groups: [{ load: 290, reps: [1] }],
    });
    expect(ex('Bench warmup @ 200')).toMatchObject({ tag: 'last-warm-up' });
    expect(ex('Bonus PR Bench @ 245')).toMatchObject({
      name: 'Bench',
      tag: 'top',
      notes: ['bonus PR'],
    });
  });

  it('reads rep ranges at their low end, with a note', () => {
    const p = ex('Bicep Curls 3x8-12');
    expect(p.groups).toEqual([{ load: null, reps: [8, 8, 8] }]);
    expect(p.guesses[0]).toMatch(/low end/);
  });

  it('leaves out planned targets with "?" and skipped work', () => {
    expect(parsePastLine('Squat Single RPE 8 290?').kind).toBe('unplaced');
    expect(parsePastLine('Ab Wheels 2x6-8 @ Skipped').kind).toBe('unplaced');
  });

  it('reads labels, bare dates and moved days', () => {
    expect(parsePastLine('Cycle 3 Week 1').kind).toBe('label');
    expect(parsePastLine('Week 2: Deload').kind).toBe('label');
    expect(parsePastLine('03/27:')).toEqual({ kind: 'date', month: 3, day: 27 });
    expect(parsePastLine('Tuesday 10/21 did wednesday 10/22')).toMatchObject({
      kind: 'date',
      month: 10,
      day: 22,
    });
  });
});

describe('years from the header', () => {
  it('puts months from the start month in the first year and the rest in the second', () => {
    const rule = yearRuleFrom('Past Data: August 2025 to May 2026');
    expect(rule).toEqual({ startMonth: 8, startYear: 2025, endYear: 2026 });
    if (!rule) throw new Error('setup');
    expect(dateFor(rule, 8, 21)).toBe('2025-08-21');
    expect(dateFor(rule, 12, 31)).toBe('2025-12-31');
    expect(dateFor(rule, 1, 2)).toBe('2026-01-02');
  });
});

describe('importPastData', () => {
  const book = makeXlsx({
    'Past Data': {
      A1: 'Past Data: August 2025 to May 2026',
      A2: { date: serialOf('2026-08-21') }, // the sheet's wrong year
      A3: 'Squat 190 3x5 @ RPE 5',
      A4: 'Bench 130 3x8',
      A5: 'Cycle 2 Week 1',
      A6: { date: serialOf('2026-09-02') },
      A7: 'Squat Single RPE 8 280?',
      A8: 'Deadlift 300 3x3',
      A9: { date: serialOf('2026-08-04') }, // a month typo for 09-04
      A10: 'Bench 135 3x5',
      B1: 'Max Cycle:',
      B2: '03/27:',
      B3: 'Squat 3x2 @ 250',
    },
  });
  const [sheet] = readWorkbook(book);
  if (!sheet) throw new Error('setup');
  const ctx = new ImportContext('2026-11-26', 'lb');
  const sessions = importPastData(ctx, 'plan.xlsx', sheet, '2026-11-26T12:00:00Z');

  it('fixes years from the header and starts a session at each date', () => {
    expect(sessions.map((s) => s.data.date)).toEqual([
      '2025-08-21',
      '2025-09-02',
      '2025-09-04',
      '2026-03-27',
    ]);
  });

  it('labels sessions with the cycle and week above them', () => {
    expect(sessions[1]?.data.notes).toBe('Cycle 2 Week 1');
  });

  it('fixes a date that goes backwards by a month, and says so', () => {
    const r = ctx.reports.find((x) => x.cell === 'A9');
    expect(r?.status).toBe('guessed');
    expect(r?.reasons.join(' ')).toMatch(/month typo/);
  });

  it('leaves out the "?" target and reports it', () => {
    expect(ctx.reports.find((x) => x.cell === 'A7')?.status).toBe('unplaced');
    expect(sessions[1]?.data.entries).toHaveLength(1);
  });

  it('logs sets with the exercise default unit', () => {
    expect(sessions[0]?.data.entries[0]?.sets[0]).toEqual({
      load: { value: 190, unit: 'lb' },
      reps: 5,
      tag: 'working',
      made: true,
      rpe: 5,
    });
  });
});
