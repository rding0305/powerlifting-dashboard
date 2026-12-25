/**
 * A block being edited while it saves itself: the draft, the saved version it was built from, and
 * what was last sent. Comparing the three with the block as loaded tells this device's own save
 * coming back from a change made on another one, so neither is lost or overwritten unasked.
 */
import { canonical } from './reportChanges.js';
import { blockSchema, type Block } from './schemas.js';

export interface BlockDraft {
  /** The saved block the draft was built from; a save expects the server to still have it. */
  base: Block;
  draft: Block;
  /** Sent, and not yet known to have landed: an answer can be lost with the signal. */
  sent?: Block[];
}

const same = (a: Block | null, b: Block | null) =>
  a !== null && b !== null && canonical(a) === canonical(b);

/** The draft as it would be saved, or null while something in it is missing. */
export function readyToSave(draft: Block): Block | null {
  const parsed = blockSchema.safeParse(draft);
  return parsed.success ? parsed.data : null;
}

/** Whether the draft has changes its base doesn't. */
export function isUnsaved({ base, draft }: BlockDraft): boolean {
  return !same(readyToSave(draft), base);
}

/** The draft against the block as loaded now; `conflict` when both changed and one must be picked. */
export function reconcile(d: BlockDraft, loaded: Block): { next: BlockDraft; conflict: boolean } {
  if (same(loaded, d.base)) return { next: d, conflict: false };
  const sent = d.sent ?? [];
  if (sent.some((b) => same(loaded, b)) || same(loaded, readyToSave(d.draft))) {
    const rest = sent.filter((b) => !same(loaded, b));
    return {
      next: { base: loaded, draft: d.draft, ...(rest.length > 0 ? { sent: rest } : {}) },
      conflict: false,
    };
  }
  if (!isUnsaved(d)) return { next: { base: loaded, draft: loaded }, conflict: false };
  return { next: d, conflict: true };
}
