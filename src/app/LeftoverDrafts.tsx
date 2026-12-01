/**
 * Once, when the app opens: sessions left on this phone with changes the server doesn't have are
 * saved. That covers a session logged without pressing Save on an older version of the app, and
 * one whose autosave failed for want of signal. Renders nothing; a save that fails is tried again
 * the next time the app opens.
 */
import { useEffect, useRef } from 'react';
import { draftStorageKey, leftoverAction, toSession } from '../lib/logDraft';
import { sessionSchema } from '../lib/schemas';
import { useAppData, useData } from './dataContext';
import { readDraft, setLeftoverPass, storedDrafts, writeDraft } from './draftStore';

export function LeftoverDrafts() {
  const data = useAppData();
  const { save } = useData();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const exercises = new Map(data.exercises.map((e) => [e.id, e.data]));
    const pass = (async () => {
      for (const { key, draft } of storedDrafts()) {
        const action = leftoverAction(draft, data.sessions);
        const athlete = data.athletes.find((a) => a.id === draft.athleteId);
        if (!action || !athlete) continue;
        const result = toSession(
          draft,
          athlete.data.unit,
          (id) => exercises.get(id)?.loadType === 'bodyweight',
        );
        // Not complete (a done set with no reps): left for Log, which says what's missing.
        if (!result.ok) continue;
        const check = sessionSchema.safeParse({
          ...result.session,
          createdAt: new Date().toISOString(),
        });
        if (!check.success) continue;
        try {
          const id = await save(
            'session',
            action === 'update' ? draft.sessionId : undefined,
            result.session,
          );
          // Log may have changed the draft meanwhile: keep its changes and add the session id.
          const now = readDraft(key);
          if (now) {
            const same = JSON.stringify(now) === JSON.stringify(draft);
            const next = { ...now, sessionId: id, ...(same ? { unsaved: false } : {}) };
            // An unplanned session moves to its own key, like Log's.
            const at = draftStorageKey(next);
            if (at !== key) writeDraft(key, null);
            writeDraft(at, next);
          }
        } catch {
          // No signal, or refused: the draft stays on the phone for next time.
        }
      }
    })();
    setLeftoverPass(pass);
  }, [data, save]);
  return null;
}
