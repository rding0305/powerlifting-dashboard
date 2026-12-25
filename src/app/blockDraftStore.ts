/**
 * Block changes the server doesn't have yet, kept on this device (localStorage) so closing the
 * app or losing signal can't lose them. Removed once saved. Storage can be blocked (private
 * browsing): reads then find nothing and writes say they failed.
 */
import { isUnsaved, reconcile, type BlockDraft } from '../lib/blockDraft';
import { blockSchema, type Block } from '../lib/schemas';

const keyOf = (blockId: string) => `block-draft:${blockId}`;

/** A stored block, or null if an older version or damage makes it unsafe to edit. */
function asBlock(value: unknown): Block | null {
  if (!value || typeof value !== 'object' || !('name' in value)) return null;
  const { name } = value;
  if (typeof name !== 'string') return null;
  // A name still being typed may be blank; everything else is always complete.
  const parsed = blockSchema.safeParse({ ...value, name: name.trim() || 'Block' });
  return parsed.success ? { ...parsed.data, name } : null;
}

export function readBlockDraft(blockId: string): BlockDraft | null {
  try {
    const raw = window.localStorage.getItem(keyOf(blockId));
    if (!raw) return null;
    const value = JSON.parse(raw) as { base?: unknown; draft?: unknown; sent?: unknown } | null;
    const base = asBlock(value?.base);
    const draft = asBlock(value?.draft);
    const sent = Array.isArray(value?.sent) ? value.sent.flatMap((b) => asBlock(b) ?? []) : [];
    return base && draft ? { base, draft, ...(sent.length > 0 ? { sent } : {}) } : null;
  } catch {
    return null;
  }
}

/** Whether this device has changes to a block that the block as loaded doesn't have. */
export function hasUnsavedChanges(blockId: string, loaded: Block): boolean {
  const kept = readBlockDraft(blockId);
  return kept !== null && isUnsaved(reconcile(kept, loaded).next);
}

/** Keep the draft, or with null forget it. False when this device can't store it. */
export function writeBlockDraft(blockId: string, draft: BlockDraft | null): boolean {
  try {
    if (draft) window.localStorage.setItem(keyOf(blockId), JSON.stringify(draft));
    else window.localStorage.removeItem(keyOf(blockId));
    return true;
  } catch {
    return false;
  }
}
