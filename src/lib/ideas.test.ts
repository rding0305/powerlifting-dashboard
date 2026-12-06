import { describe, expect, it } from 'vitest';
import { isReady, parkedFor } from './ideas';

describe('parking lot wording', () => {
  it('says how long an idea has been parked, in days then whole weeks', () => {
    expect(parkedFor('2026-12-06', '2026-12-06')).toBe('Parked today');
    expect(parkedFor('2026-12-05', '2026-12-06')).toBe('Parked 1 day');
    expect(parkedFor('2026-11-23', '2026-12-06')).toBe('Parked 13 days');
    expect(parkedFor('2026-11-22', '2026-12-06')).toBe('Parked 2 weeks');
    expect(parkedFor('2026-10-01', '2026-12-06')).toBe('Parked 9 weeks');
    // A clock behind the server's stamp never shows a negative age.
    expect(parkedFor('2026-12-07', '2026-12-06')).toBe('Parked today');
  });

  it('marks an idea ready after six weeks', () => {
    expect(isReady('2026-10-26', '2026-12-06')).toBe(false); // 41 days
    expect(isReady('2026-10-25', '2026-12-06')).toBe(true); // 42 days
  });
});
