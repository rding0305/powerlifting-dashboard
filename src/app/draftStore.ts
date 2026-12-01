/**
 * Sessions being logged, kept on this phone (localStorage) as well as saved to the server as they
 * go: a basement gym may have no signal, so the phone's copy is what a failed save falls back on.
 * Each draft lives under `draftStorageKey`. Storage can be blocked (private browsing): every
 * read and write here then quietly does nothing.
 */
import { addDays } from '../lib/days';
import type { Draft } from '../lib/logDraft';

const PREFIX = 'draft:';

export function readDraft(key: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Draft> | null;
    // A draft from an older version of the app, or a damaged one, is ignored, not trusted.
    return value &&
      Array.isArray(value.entries) &&
      typeof value.date === 'string' &&
      typeof value.athleteId === 'string'
      ? (value as Draft)
      : null;
  } catch {
    return null;
  }
}

export function writeDraft(key: string, draft: Draft | null): void {
  try {
    if (draft) window.localStorage.setItem(key, JSON.stringify(draft));
    else window.localStorage.removeItem(key);
  } catch {
    // Storage blocked: the draft lives only as long as its screen.
  }
}

/** Every draft kept on this phone, with its key. */
export function storedDrafts(): { key: string; draft: Draft }[] {
  try {
    return Object.keys(window.localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .flatMap((key) => {
        const draft = readDraft(key);
        return draft ? [{ key, draft }] : [];
      });
  } catch {
    return [];
  }
}

/** Drafts for days more than two weeks ago were abandoned: don't keep training data around. */
export function pruneOldDrafts(today: string): void {
  try {
    const cutoff = addDays(today, -14);
    for (const k of Object.keys(window.localStorage)) {
      const date = /^draft:[^:]+:(\d{4}-\d{2}-\d{2}):/.exec(k)?.[1];
      if (date && date < cutoff) window.localStorage.removeItem(k);
    }
  } catch {
    // Storage blocked: nothing to prune.
  }
}

/**
 * The app-open pass that saves drafts left on this phone (see LeftoverDrafts). Log waits for it
 * before its own first save, so the same draft is never saved as two sessions.
 */
let leftovers: Promise<void> = Promise.resolve();

export function setLeftoverPass(pass: Promise<void>): void {
  leftovers = pass;
}

export function leftoverPass(): Promise<void> {
  return leftovers;
}
