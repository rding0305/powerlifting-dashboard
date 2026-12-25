/**
 * The block editor's draft, saved by itself: a moment after each change, and at once on leaving
 * the editor, hiding the app or getting signal back. Until a change is saved it is also kept on
 * this device. One save runs at a time, each expecting the version the draft was built from.
 */
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../app/api';
import { readBlockDraft, writeBlockDraft } from '../../app/blockDraftStore';
import { useData, type Rec } from '../../app/dataContext';
import { isUnsaved, readyToSave, reconcile, type BlockDraft } from '../../lib/blockDraft';
import type { Block } from '../../lib/schemas';

/** Long enough that typing a name is one save, short enough to finish before a tab is closed. */
const SAVE_AFTER_MS = 800;
const RETRY_AFTER_MS = 15_000;
const UNDO_STEPS = 50;
/** Saves with a lost answer worth remembering: more would only fill the device's storage. */
const SENT_KEPT = 5;

/**
 * The save under way for each block, giving what landed: an editor reopened meanwhile waits for
 * it, then builds on it.
 */
const underWay = new Map<string, Promise<Block | null>>();

/** The changes kept on this device, if any, or the block as loaded. */
function startingDraft(block: Rec<Block>): BlockDraft {
  const kept = readBlockDraft(block.id);
  if (!kept) return { base: block.data, draft: block.data };
  // The editor just left may still be saving this very draft: know it when it lands.
  const last = readyToSave(kept.draft);
  return last ? { ...kept, sent: [...(kept.sent ?? []), last].slice(-SENT_KEPT) } : kept;
}

const NO_SIGNAL =
  'Not saved yet: no connection. Your changes are kept on this device and save when the signal is back.';
const NO_SIGNAL_NO_COPY =
  'Not saved yet: no connection, and this device can’t keep a copy. Leave this open until it saves.';

export function useBlockDraft(block: Rec<Block>) {
  const { save } = useData();
  const [state, setState] = useState<BlockDraft>(() => startingDraft(block));
  const [history, setHistory] = useState<Block[]>([]);
  /** The text box the last change was typed in: typing on in it is the same step to undo. */
  const [typingIn, setTypingIn] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  // The loaded block changes when a save lands and when another device saves.
  const { next: current, conflict } = reconcile(state, block.data);
  if (current !== state) {
    setState(current);
    if (current.draft !== state.draft) {
      // Undoing past another device's change would quietly take it back.
      setHistory([]);
      setTypingIn(null);
    }
  }
  const unsaved = isUnsaved(current);

  // The newest draft, for saves that outlive the render (and the screen) that started them.
  const latest = useRef({ current, conflict });
  const running = useRef<Promise<unknown> | null>(null);
  const again = useRef(false);
  const closed = useRef(false);

  function flush(): Promise<unknown> {
    if (running.current) {
      again.current = true;
      return running.current;
    }
    // Read through a call: the loop's own `again.current = false` would narrow it to false.
    const changedSince = () => again.current;
    const before = underWay.get(block.id);
    const run = (async () => {
      let landed = (await before) ?? null;
      if (landed) {
        const { next, conflict: asking } = reconcile(latest.current.current, landed);
        latest.current = { current: next, conflict: asking };
      }
      do {
        again.current = false;
        const { current: now, conflict: asking } = latest.current;
        const data = readyToSave(now.draft);
        if (closed.current || asking || !data || !isUnsaved(now)) break;
        const sending = { ...now, sent: [...(now.sent ?? []), data].slice(-SENT_KEPT) };
        latest.current = { current: sending, conflict: false };
        setState(sending);
        writeBlockDraft(block.id, sending);
        setFailure(null);
        try {
          await save('block', block.id, data, now.base);
          landed = data;
          // Unless the reloaded block has already moved the draft on to a newer version.
          const at = latest.current.current;
          if (at.base === now.base) {
            const next = { base: data, draft: at.draft };
            latest.current = { current: next, conflict: false };
            setState(next);
          }
          // An editor opened since may have stored newer changes: only what landed is forgotten.
          const stored = readBlockDraft(block.id);
          if (stored && !isUnsaved(reconcile(stored, data).next)) writeBlockDraft(block.id, null);
        } catch (e) {
          // Refused as changed elsewhere (409): the reloaded block then asks which to keep.
          const kept = readBlockDraft(block.id) !== null;
          setFailure(
            e instanceof ApiError && e.status !== 0
              ? `Not saved: ${e.message}`
              : kept
                ? NO_SIGNAL
                : NO_SIGNAL_NO_COPY,
          );
          break;
        }
      } while (changedSince());
      return landed;
    })();
    running.current = run;
    underWay.set(block.id, run);
    return run.finally(() => {
      running.current = null;
      if (underWay.get(block.id) === run) underWay.delete(block.id);
    });
  }

  const flushRef = useRef(flush);
  useEffect(() => {
    latest.current = { current, conflict };
    flushRef.current = flush;
  });

  useEffect(() => {
    if (closed.current) return;
    writeBlockDraft(block.id, unsaved ? current : null);
    if (!unsaved || conflict) return;
    const timer = window.setTimeout(() => void flushRef.current(), SAVE_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [block.id, current, unsaved, conflict, retry]);

  useEffect(() => {
    if (failure === null) return;
    const timer = window.setTimeout(() => {
      setRetry((n) => n + 1);
    }, RETRY_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [failure, retry]);

  useEffect(() => {
    const now = () => void flushRef.current();
    const hidden = () => {
      if (document.visibilityState === 'hidden') now();
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('online', now);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('online', now);
      now();
    };
  }, []);

  /** Set the draft now, for a save started before the next render too. */
  const put = (next: BlockDraft) => {
    latest.current = { current: next, conflict: false };
    setState(next);
    setFailure(null);
  };

  return {
    draft: current.draft,
    unsaved,
    conflict,
    /** What stands in the way of saving, if anything. */
    problem:
      unsaved && !readyToSave(current.draft)
        ? current.draft.name.trim()
          ? 'Not saved yet. Something is missing or out of range: check names, dates and numbers.'
          : 'Not saved yet. Give the block a name.'
        : unsaved
          ? failure
          : null,
    canUndo: history.length > 0 && !conflict,
    /** Change the draft. `field` names a text box, so typing in it is one step to undo. */
    change: (draft: Block, field: string | null = null) => {
      if (field === null || field !== typingIn) {
        setHistory((h) => [...h.slice(1 - UNDO_STEPS), current.draft]);
      }
      setTypingIn(field);
      const next = { ...current, draft };
      latest.current = { current: next, conflict };
      setState(next);
    },
    /** Take back the last change. */
    undo: () => {
      const draft = history[history.length - 1] ?? current.draft;
      setHistory((h) => h.slice(0, -1));
      setTypingIn(null);
      put({ ...current, draft });
    },
    /** Both devices changed it: save this one's over the other's. */
    keepMine: () => {
      put({ base: block.data, draft: current.draft });
    },
    /** Both devices changed it: drop this one's changes. */
    useOther: () => {
      setHistory([]);
      setTypingIn(null);
      put({ base: block.data, draft: block.data });
    },
    /** Stop saving, for deleting the block; lets a save under way finish first. */
    close: async () => {
      closed.current = true;
      await running.current;
    },
    /** The delete failed: save again. */
    reopen: () => {
      closed.current = false;
      setRetry((n) => n + 1);
    },
  };
}
