/**
 * Cell readers, tested on synthetic values shaped like the coach's sheets (no real training data
 * is committed).
 */
import { describe, expect, it } from 'vitest';
import { readEffort, readLoads, readReps } from './cells.js';
import { serialOf } from './testXlsx.js';
import type { Cell } from './xlsx.js';

const s = (value: string): Cell => ({ kind: 'string', value });
const n = (value: number): Cell => ({ kind: 'number', value });
const d = (date: string): Cell => ({ kind: 'date', value: date, serial: serialOf(date) });

describe('readLoads', () => {
  it('reads a number or numeric text in the given unit', () => {
    expect(readLoads(n(272.5), 'lb', false).value.loads).toEqual([{ value: 272.5, unit: 'lb' }]);
    expect(readLoads(s('260'), 'lb', false).value.loads).toEqual([{ value: 260, unit: 'lb' }]);
  });

  it('reads a ramp as one load per set', () => {
    expect(readLoads(s('200, 210,220'), 'lb', false).value.loads.map((l) => l?.value)).toEqual([
      200, 210, 220,
    ]);
  });

  it('reads "60s" as dumbbells per hand and keeps parenthesised text as a note', () => {
    const r = readLoads(s('70s'), 'lb', false);
    expect(r.value.loads).toEqual([{ value: 70, unit: 'lb' }]);
    expect(r.notes).toContain('per hand');
    const machine = readLoads(s('90(other machine'), 'lb', false);
    expect(machine.value.loads).toEqual([{ value: 90, unit: 'lb' }]);
    expect(machine.notes).toEqual(['other machine']);
  });

  it('reads a kg suffix as kg', () => {
    expect(readLoads(s('150kg'), 'lb', false).value.loads).toEqual([{ value: 150, unit: 'kg' }]);
  });

  it('treats 0 or a blank bodyweight exercise as bodyweight only', () => {
    expect(readLoads(n(0), 'lb', true).value.loads).toEqual([null]);
    expect(readLoads(undefined, 'lb', true).value.loads).toEqual([null]);
  });

  it('flags a blank weight on a loaded exercise', () => {
    const r = readLoads(undefined, 'lb', false);
    expect(r.value.loads).toEqual([]);
    expect(r.guesses[0]).toMatch(/No weight/);
  });

  it('splits a six-digit number that lost its comma, and says so', () => {
    const r = readLoads(n(230245), 'lb', false);
    expect(r.value.loads.map((l) => l?.value)).toEqual([230, 245]);
    expect(r.guesses[0]).toMatch(/missing comma/);
  });

  it('reports text it cannot read instead of guessing', () => {
    const r = readLoads(s('heavy'), 'lb', false);
    expect(r.value.loads).toEqual([]);
    expect(r.guesses[0]).toMatch(/Couldn't read/);
  });
});

describe('readReps', () => {
  it('repeats a number for every set', () => {
    expect(readReps(n(4), 3).value).toEqual({ kind: 'fixed', perSet: [4, 4, 4] });
  });

  it('recovers Excel-mangled "a/b" as reps per set for two sets', () => {
    const r = readReps(d('2026-09-07'), 2);
    expect(r.value).toEqual({ kind: 'fixed', perSet: [9, 7] });
    expect(r.guesses[0]).toMatch(/turned "9\/7" into a date/);
  });

  it('recovers an Excel-mangled "8-12" as a rep range', () => {
    expect(readReps(d('2026-08-12'), 1).value).toEqual({ kind: 'range', min: 8, max: 12 });
  });

  it('reads AMRAP and Failure', () => {
    expect(readReps(s('AMRAP'), 1).value).toEqual({ kind: 'amrap' });
    expect(readReps(s('Failure'), 1).value).toEqual({ kind: 'amrap' });
  });

  it('reads per-set lists, rounding half reps down with a note', () => {
    expect(readReps(s('13, 11'), 2).value).toEqual({ kind: 'fixed', perSet: [13, 11] });
    const half = readReps(s('5,5,4.5'), 3);
    expect(half.value).toEqual({ kind: 'fixed', perSet: [5, 5, 4] });
    expect(half.guesses[0]).toMatch(/Half reps/);
  });
});

describe('readEffort', () => {
  it('reads a whole or half number as RPE and other decimals as a rep time', () => {
    expect(readEffort(n(7.5), 1).value.rpe).toEqual([7.5]);
    expect(readEffort(n(1.311), 1).value.repTimes).toEqual([1.311]);
  });

  it('reads a list of rep times, with or without the s, keeping gaps by position', () => {
    expect(readEffort(s('0.91s, 1.02s, 1.3s'), 3).value.repTimes).toEqual([0.91, 1.02, 1.3]);
    expect(readEffort(s('.951, .962, .931'), 3).value.repTimes).toEqual([0.951, 0.962, 0.931]);
    expect(readEffort(s('1.111s,,,0.999s'), 4).value.repTimes).toEqual([
      1.111,
      undefined,
      undefined,
      0.999,
    ]);
    expect(readEffort(s('1.101s, 1.002s, '), 2).value.repTimes).toEqual([1.101, 1.002]);
  });

  it('keeps a note in parentheses next to a time', () => {
    const r = readEffort(s('.96s, 1.21s(bar path), 2.3s'), 3);
    expect(r.value.repTimes).toEqual([0.96, 1.21, 2.3]);
    expect(r.notes).toEqual(['bar path']);
  });

  it('reads "1st set … 3rd set" times into their sets', () => {
    expect(readEffort(s('1.1s 1st set, 0.9s 3rd set'), 3).value.repTimes).toEqual([
      1.1,
      undefined,
      0.9,
    ]);
  });

  it('reads RPE with a time: "7(1.2s)", "9 (1.4s)" and "8,1.25"', () => {
    expect(readEffort(s('7(1.2s)'), 1).value).toMatchObject({ rpe: [7], repTimes: [1.2] });
    expect(readEffort(s('9 (1.4s)'), 1).value).toMatchObject({ rpe: [9], repTimes: [1.4] });
    expect(readEffort(s('8,1.250'), 1).value).toMatchObject({ rpe: [8], repTimes: [1.25] });
  });

  it('uses the corrected RPE in "8 (actual was 7.5)" and "6 (7 truly)"', () => {
    expect(readEffort(s('8 (actual was 7.5)'), 1).value.rpe).toEqual([7.5]);
    expect(readEffort(s('6 (7 truly)'), 1).value.rpe).toEqual([7]);
  });

  it('reads RPE ranges at their middle, keeping the note', () => {
    const r = readEffort(s('RPE 6-8, try 250 next time'), 2);
    expect(r.value.rpe).toEqual([7]);
    expect(r.notes).toEqual(['try 250 next time']);
    expect(readEffort(s('5-5.5'), 1).value.rpe).toEqual([5.5]);
  });

  it('reads AMRAP results written as reps, with any RPE and the whole text as a note', () => {
    expect(readEffort(s('13 reps'), 1).value.amrapReps).toBe(13);
    expect(readEffort(s('11 reps - RPE 10'), 1).value).toMatchObject({ amrapReps: 11, rpe: [10] });
    const next = readEffort(s('15, go to 60 next time'), 1);
    expect(next.value.amrapReps).toBe(15);
    expect(next.notes).toEqual(['15, go to 60 next time']);
  });

  it('recovers an Excel-mangled RPE pair per set, or as a range', () => {
    expect(readEffort(d('2026-08-09'), 2).value.rpe).toEqual([8, 9]);
    expect(readEffort(d('2026-07-08'), 3).value.rpe).toEqual([7.5]);
  });

  it('reads skipped, failed and opener', () => {
    expect(readEffort(s('skipped'), 2).value.skipped).toBe(true);
    expect(readEffort(s('failed'), 1).value.missedLast).toBe(true);
    expect(readEffort(s('Opener'), 1).value.opener).toBe(true);
  });

  it('reads "did 5 then 3" as reps per set', () => {
    expect(readEffort(s('did 6 then 4'), 2).value.repsPerSet).toEqual([6, 4]);
  });

  it('keeps plain words as a note and reads nothing else from them', () => {
    const r = readEffort(s('Stricter form'), 2);
    expect(r.value).toEqual({ rpe: [], repTimes: [] });
    expect(r.notes).toEqual(['Stricter form']);
  });
});
