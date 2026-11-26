import { describe, expect, it } from 'vitest';
import { backupAge, daysAgo } from './status';

const now = new Date('2026-11-26T17:00:00Z');

describe('backupAge', () => {
  it('nudges when there is no backup yet', () => {
    expect(backupAge(null, now)).toEqual({ days: null, due: true });
  });

  it('counts whole days and nudges from 7 on', () => {
    expect(backupAge('2026-11-26T09:00:00.000Z', now)).toEqual({ days: 0, due: false });
    expect(backupAge('2026-11-20T18:00:00.000Z', now)).toEqual({ days: 5, due: false });
    expect(backupAge('2026-11-19T17:00:00.000Z', now)).toEqual({ days: 7, due: true });
  });
});

describe('daysAgo', () => {
  it('says today, yesterday or N days ago', () => {
    expect([0, 1, 9].map(daysAgo)).toEqual(['today', 'yesterday', '9 days ago']);
  });
});
