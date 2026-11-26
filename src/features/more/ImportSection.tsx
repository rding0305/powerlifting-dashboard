/**
 * Upload an import file made by `npm run import:sheets`. The file is checked here first (so a
 * wrong file fails fast with a clear message), then again by the server.
 */
import { useId, useState } from 'react';
import { z } from 'zod';
import { api, ApiError } from '../../app/api';
import { useData } from '../../app/dataContext';
import { Button, Problem } from '../../app/ui';
import { importBundleSchema } from '../../lib/importBundle';

const resultSchema = z.object({
  athleteCreated: z.boolean(),
  exercisesCreated: z.number(),
  exercisesMatched: z.number(),
  blocks: z.number(),
  sessions: z.number(),
  meets: z.number(),
});

type Result = z.infer<typeof resultSchema>;

export function ImportSection() {
  const { reload } = useData();
  const ids = { file: useId(), heading: useId() };
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Result | null>(null);

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        throw new Error('That file isn’t an import file (it isn’t JSON).');
      }
      const bundle = importBundleSchema.safeParse(parsed);
      if (!bundle.success) {
        throw new Error('That file isn’t an import file from npm run import:sheets.');
      }
      setDone(await api('/api/edit/import', { body: bundle.data, schema: resultSchema }));
      await reload();
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={ids.heading} className="flex flex-col gap-3">
      <h2 id={ids.heading} className="text-lead font-semibold">
        Import training history
      </h2>
      <p className="text-iron-2">
        Choose the import file from your <code>private</code> folder. Uploading the same file again
        replaces what it added; nothing is duplicated.
      </p>
      <label htmlFor={ids.file} className="font-semibold">
        Import file
      </label>
      <input
        id={ids.file}
        type="file"
        accept="application/json,.json"
        className="min-h-11"
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          setDone(null);
          setError(null);
        }}
      />
      <div>
        <Button disabled={!file || busy} onClick={() => void upload()}>
          {busy ? 'Uploading…' : 'Upload import file'}
        </Button>
      </div>
      <div role="status" aria-live="polite" className="empty:sr-only">
        {done && (
          <p>
            Imported {done.blocks} blocks, {done.sessions} sessions and {done.meets} meet
            {done.meets === 1 ? '' : 's'}. {done.exercisesCreated} new exercises,{' '}
            {done.exercisesMatched} matched existing ones.
            {done.athleteCreated ? ' A new athlete was added.' : ''}
          </p>
        )}
      </div>
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
    </section>
  );
}
