import { describe, expect, it } from 'vitest';
import { isUnsaved, readyToSave, reconcile } from './blockDraft';
import type { Block } from './schemas';

const block = (name: string): Block => ({
  athleteId: 'a1',
  name,
  type: 'strength',
  startDate: '2026-12-26',
  weeks: 1,
  daysPerWeek: 4,
  status: 'draft',
  days: [],
});
const [A, B, C] = [block('A'), block('B'), block('C')];

describe('reconcile', () => {
  it('keeps the draft while the loaded block is the one it was built from', () => {
    const d = { base: A, draft: B };
    expect(reconcile(d, { ...A })).toEqual({ next: d, conflict: false });
  });

  it('follows a change from another device when nothing here is unsaved', () => {
    expect(reconcile({ base: A, draft: A }, B)).toEqual({
      next: { base: B, draft: B },
      conflict: false,
    });
  });

  it('knows its own save coming back, even with newer changes made meanwhile', () => {
    expect(reconcile({ base: A, draft: C, sent: [B] }, B)).toEqual({
      next: { base: B, draft: C },
      conflict: false,
    });
    expect(reconcile({ base: A, draft: B }, B)).toEqual({
      next: { base: B, draft: B },
      conflict: false,
    });
  });

  it('knows an earlier save whose answer was lost, after a later one was tried', () => {
    const D = block('D');
    expect(reconcile({ base: A, draft: D, sent: [B, C] }, B)).toEqual({
      next: { base: B, draft: D, sent: [C] },
      conflict: false,
    });
  });

  it('never drops or overwrites when both sides changed: it asks', () => {
    const d = { base: A, draft: B };
    expect(reconcile(d, C)).toEqual({ next: d, conflict: true });
  });
});

describe('isUnsaved', () => {
  it('compares what would be saved, so a trailing space being typed isn’t a change', () => {
    expect(isUnsaved({ base: A, draft: { ...A, name: 'A ' } })).toBe(false);
    expect(isUnsaved({ base: A, draft: B })).toBe(true);
  });

  it('counts a draft that can’t be saved yet as unsaved', () => {
    const d = { base: A, draft: { ...A, name: '' } };
    expect(readyToSave(d.draft)).toBeNull();
    expect(isUnsaved(d)).toBe(true);
  });
});
