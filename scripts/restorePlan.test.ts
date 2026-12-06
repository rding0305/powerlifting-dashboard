import { describe, expect, it } from 'vitest';
import type { RawRecord } from '../api/_lib/store.js';
import { describeCounts, keyVersions, parseRestoreArgs, USAGE } from './restorePlan.js';

describe('parseRestoreArgs', () => {
  it('takes one file and an optional --check', () => {
    expect(parseRestoreArgs(['backup.jsonl'])).toEqual({ file: 'backup.jsonl', checkOnly: false });
    expect(parseRestoreArgs(['--check', 'backup.jsonl'])).toEqual({
      file: 'backup.jsonl',
      checkOnly: true,
    });
  });

  it('refuses no file, two files, or an unknown option', () => {
    expect(parseRestoreArgs([])).toEqual({ error: USAGE });
    expect(parseRestoreArgs(['a', 'b'])).toEqual({ error: USAGE });
    expect(parseRestoreArgs(['a', '--force'])).toEqual({
      error: `Unknown option --force. ${USAGE}`,
    });
  });
});

describe('keyVersions', () => {
  it('lists each data key version once, lowest first', () => {
    const r = (k: number) => ({ k }) as RawRecord;
    expect(keyVersions([r(2), r(1), r(2)])).toEqual([1, 2]);
    expect(keyVersions([])).toEqual([]);
  });
});

describe('describeCounts', () => {
  it('names what the backup holds, singular or plural, skipping empty kinds', () => {
    expect(
      describeCounts({
        settings: 1,
        athlete: 3,
        exercise: 40,
        block: 1,
        meet: 0,
        note: 2,
        idea: 1,
        target: 0,
        session: 212,
        day: 30,
        report: 0,
        push: 0,
      }),
    ).toBe(
      '1 settings record, 3 athletes, 40 exercises, 1 block, 2 athlete notes, 1 parked idea, 212 sessions, 30 daily logs',
    );
    expect(
      describeCounts({
        settings: 0,
        athlete: 0,
        exercise: 0,
        block: 0,
        meet: 0,
        note: 0,
        idea: 0,
        target: 0,
        session: 0,
        day: 0,
        report: 0,
        push: 0,
      }),
    ).toBe('no records');
  });
});
