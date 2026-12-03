import { describe, expect, it } from 'vitest';
import type { AppData } from './dataContext';
import { withSaved } from './withSaved';

const empty = { notes: [], sessions: [] } as unknown as AppData;

describe('withSaved', () => {
  it('gives a new note a local createdAt, as the server does, so lists sorted by it work', () => {
    const next = withSaved(empty, 'note', 'n1', { athleteId: 'a1', text: 'Pulls sumo.' });
    const note = next.notes[0];
    expect(note?.id).toBe('n1');
    expect(typeof note?.data.createdAt).toBe('string');
    expect(() =>
      [...next.notes].sort((a, b) => a.data.createdAt.localeCompare(b.data.createdAt)),
    ).not.toThrow();
  });

  it('keeps an edited record’s own createdAt', () => {
    const d: AppData = {
      ...empty,
      notes: [
        { id: 'n1', data: { athleteId: 'a1', text: 'Old', createdAt: '2026-10-01T00:00:00.000Z' } },
      ],
    };
    const next = withSaved(d, 'note', 'n1', { athleteId: 'a1', text: 'New' });
    expect(next.notes[0]?.data).toEqual({
      athleteId: 'a1',
      text: 'New',
      createdAt: '2026-10-01T00:00:00.000Z',
    });
  });
});
