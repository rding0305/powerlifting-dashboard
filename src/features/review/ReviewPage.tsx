/**
 * Review (spec parts 3–5), per athlete: the latest weekly or block report and what to do about it,
 * then how to write the next one (download the facts, have Claude write the report in the coding
 * chat, upload it), then the athlete notes every report reads first.
 */
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { api, ApiError } from '../../app/api';
import { useAthlete } from '../../app/athleteContext';
import { useAppData, useData } from '../../app/dataContext';
import { downloadFile } from '../../app/download';
import { Segmented } from '../../app/Segmented';
import { Button, Page, Problem } from '../../app/ui';
import { todayIn } from '../../lib/dates';
import { addDays, weekday, weekStart } from '../../lib/days';
import {
  replacedBy,
  reportRecordSchema,
  reportUploadSchema,
  type ReportKind,
  type ReportRecord,
} from '../../lib/reports';
import { field } from '../plan/shared';
import { periodText, shortDay, weekLabel } from './format';
import { ReportView, type ReviewOp } from './ReportView';

const KINDS = [
  ['weekly', 'Weekly'],
  ['block', 'Block'],
] as const;

const listSchema = z.object({
  records: z.array(z.object({ id: z.string(), data: reportRecordSchema })),
});
type Listed = z.infer<typeof listSchema>['records'][number];

/** One athlete's reports, loaded when the athlete changes and after every write. */
function useReports(athleteId: string | undefined) {
  // Kept with the athlete they belong to, so switching athletes shows "loading", never stale ones.
  const [loaded, setLoaded] = useState<{ athleteId: string; records: Listed[] } | null>(null);
  const [error, setError] = useState<{ athleteId: string; message: string } | null>(null);
  const fetchFor = useCallback(async (id: string) => {
    try {
      const r = await api(`/api/data/reports?athleteId=${encodeURIComponent(id)}`, {
        schema: listSchema,
      });
      setLoaded({ athleteId: id, records: r.records });
      setError(null);
    } catch (e) {
      setError({
        athleteId: id,
        message: e instanceof ApiError ? e.message : 'Could not load the reports.',
      });
    }
  }, []);
  const load = useCallback(async () => {
    if (athleteId) await fetchFor(athleteId);
  }, [athleteId, fetchFor]);
  // State is set only in the promise callbacks, never synchronously in the effect.
  useEffect(() => {
    if (!athleteId) return;
    let current = true;
    api(`/api/data/reports?athleteId=${encodeURIComponent(athleteId)}`, {
      schema: listSchema,
    }).then(
      (r) => {
        if (current) setLoaded({ athleteId, records: r.records });
      },
      (e: unknown) => {
        if (current) {
          setError({
            athleteId,
            message: e instanceof ApiError ? e.message : 'Could not load the reports.',
          });
        }
      },
    );
    return () => {
      current = false;
    };
  }, [athleteId]);
  return {
    records: loaded && loaded.athleteId === athleteId ? loaded.records : null,
    error: error && error.athleteId === athleteId ? error.message : null,
    load,
  };
}

function WriteReport({
  kind,
  athleteId,
  onUploaded,
}: {
  kind: ReportKind;
  athleteId: string;
  onUploaded: (id: string, unverified: string[]) => Promise<void>;
}) {
  const ids = { heading: useId(), pick: useId(), file: useId() };
  const data = useAppData();
  const today = todayIn(new Date());
  const thisWeek = weekStart(today);
  // On Sunday the week is complete; earlier in the week, the last full week is the default.
  const weeks = Array.from({ length: 12 }, (_, i) => addDays(thisWeek, -7 * i));
  const blocks = data.blocks
    .filter((b) => b.data.athleteId === athleteId && b.data.startDate <= today)
    .sort((a, b) => b.data.startDate.localeCompare(a.data.startDate));
  const [week, setWeek] = useState(weekday(today) === 6 ? thisWeek : addDays(thisWeek, -7));
  const [blockId, setBlockId] = useState(
    blocks.find((b) => b.data.status === 'active')?.id ?? blocks[0]?.id ?? '',
  );
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<'download' | 'upload' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy('download');
    setError(null);
    setMessage(null);
    try {
      const q =
        kind === 'weekly'
          ? `kind=weekly&athleteId=${athleteId}&week=${week}`
          : `kind=block&athleteId=${athleteId}&blockId=${blockId}`;
      const name = await downloadFile(`/api/download/facts?${q}`);
      setMessage(`Saved ${name}. Move it into the private folder.`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The download failed. Try again.');
    } finally {
      setBusy(null);
    }
  }

  async function upload() {
    if (!file) return;
    setBusy('upload');
    setError(null);
    setMessage(null);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        throw new Error('That file isn’t a report (it isn’t JSON).');
      }
      const check = reportUploadSchema.safeParse(parsed);
      if (!check.success) {
        const issue = check.error.issues[0];
        throw new Error(
          `That file isn’t a report in the expected shape${
            issue ? ` (${issue.path.join('.')}: ${issue.message})` : ''
          }.`,
        );
      }
      if (check.data.report.kind !== kind) {
        throw new Error(
          `That’s a ${check.data.report.kind} report. Switch to ${check.data.report.kind === 'weekly' ? 'Weekly' : 'Block'} to upload it.`,
        );
      }
      const result = await api('/api/edit/report', {
        body: { athleteId, upload: parsed },
        schema: z.object({ id: z.string(), unverified: z.array(z.string()) }),
      });
      setFile(null);
      await onUploaded(result.id, result.unverified);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The upload failed. Try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby={ids.heading} className="flex flex-col gap-3">
      <h2 id={ids.heading} className="text-lead font-semibold">
        Write a {kind === 'weekly' ? 'weekly' : 'block'} report
      </h2>
      <ol className="list-decimal pl-5 text-iron-2">
        <li>Download the facts and move the file into the project’s private folder.</li>
        <li>
          In the coding chat, ask Claude to write the report from it, following{' '}
          <code>docs/reports/{kind === 'weekly' ? 'weekly' : 'block'}.md</code>.
        </li>
        <li>Upload the report file here. Numbers not found in the facts are flagged.</li>
      </ol>
      <div>
        <label htmlFor={ids.pick} className="font-semibold">
          {kind === 'weekly' ? 'Week' : 'Block'}
        </label>
        {kind === 'weekly' ? (
          <select
            id={ids.pick}
            className={field}
            value={week}
            onChange={(e) => {
              setWeek(e.target.value);
            }}
          >
            {weeks.map((w) => (
              <option key={w} value={w}>
                {weekLabel(w)}
                {w === thisWeek ? ' (this week)' : ''}
              </option>
            ))}
          </select>
        ) : blocks.length === 0 ? (
          <p id={ids.pick} className="text-iron-2">
            No block has started yet.
          </p>
        ) : (
          <select
            id={ids.pick}
            className={field}
            value={blockId}
            onChange={(e) => {
              setBlockId(e.target.value);
            }}
          >
            {blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.data.name} (from {b.data.startDate})
              </option>
            ))}
          </select>
        )}
      </div>
      <div>
        <Button
          disabled={busy !== null || (kind === 'block' && !blockId)}
          onClick={() => void download()}
        >
          {busy === 'download' ? 'Downloading…' : 'Download the facts'}
        </Button>
      </div>
      <label htmlFor={ids.file} className="font-semibold">
        Report file
      </label>
      <input
        id={ids.file}
        type="file"
        accept="application/json,.json"
        className="min-h-11"
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          setError(null);
          setMessage(null);
        }}
      />
      <div>
        <Button kind="quiet" disabled={!file || busy !== null} onClick={() => void upload()}>
          {busy === 'upload' ? 'Uploading…' : 'Upload the report'}
        </Button>
      </div>
      <div role="status" aria-live="polite" className="empty:sr-only">
        {message && <p>{message}</p>}
      </div>
      <div role="alert" className="empty:sr-only">
        {error && <Problem>{error}</Problem>}
      </div>
    </section>
  );
}

function NotesSection({ athleteId, name }: { athleteId: string; name: string }) {
  const ids = { heading: useId(), add: useId() };
  const data = useAppData();
  const { save, remove } = useData();
  const notes = data.notes
    .filter((n) => n.data.athleteId === athleteId)
    .sort((a, b) => a.data.createdAt.localeCompare(b.data.createdAt));
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That didn’t save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={ids.heading} className="flex flex-col gap-3">
      <h2 id={ids.heading} className="text-lead font-semibold">
        Athlete notes
      </h2>
      <p className="text-iron-2">
        Things that are always true for {name} (“pulls sumo”, “long shifts on Thursdays”). Every
        report reads these first and follows them.
      </p>
      {notes.length > 0 && (
        <ul className="flex flex-col divide-y divide-hairline rounded-lg bg-surface">
          {notes.map((n) => (
            <li key={n.id} className="flex items-start justify-between gap-2 py-1 pl-4">
              <p className="py-2">{n.data.text}</p>
              <Button
                kind="subtle"
                aria-label={`Remove note: ${n.data.text}`}
                disabled={busy}
                onClick={() => void act(() => remove('note', n.id))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <label htmlFor={ids.add} className="font-semibold">
        New note
      </label>
      <textarea
        id={ids.add}
        rows={2}
        maxLength={500}
        className={`${field} py-2`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      <div>
        <Button
          kind="quiet"
          disabled={busy || !text.trim()}
          onClick={() =>
            void act(async () => {
              await save('note', undefined, { athleteId, text: text.trim() });
              setText('');
            })
          }
        >
          Add note
        </Button>
      </div>
      <div role="alert" className="empty:sr-only">
        {error && <Problem>{error}</Problem>}
      </div>
    </section>
  );
}

export function ReviewPage() {
  const { selected } = useAthlete();
  const { reload } = useData();
  const [params, setParams] = useSearchParams();
  const kind: ReportKind = params.get('kind') === 'block' ? 'block' : 'weekly';
  const { records, error, load } = useReports(selected?.id);
  const ofKind = useMemo(
    () => (records ?? []).filter((r) => r.data.content.kind === kind),
    [records, kind],
  );
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The newest one that no later review of its block archived (the list is by period end).
  const latest = ofKind.find((r) => !replacedBy(r, ofKind)) ?? ofKind[0] ?? null;
  const shown = ofKind.find((r) => r.id === pickedId) ?? latest;
  const replacement = shown ? replacedBy(shown, ofKind) : undefined;
  const pickId = useId();

  const run = useCallback(
    async (op: ReviewOp) => {
      if (!shown) return;
      try {
        await api('/api/edit/review', { body: { reportId: shown.id, ...op } });
      } catch (e) {
        // Archived meanwhile (a newer review came from another device): show that.
        if (e instanceof ApiError && e.status === 409) await load();
        throw e;
      }
      await load();
      // Apply and Undo change the plan, which every other tab reads.
      if (op.op === 'apply' || op.op === 'undo') await reload();
    },
    [shown, load, reload],
  );

  if (!selected) {
    return (
      <Page title="Review">
        <p className="text-iron-2">Add an athlete in More to write reports.</p>
      </Page>
    );
  }

  const report: ReportRecord | null = shown?.data ?? null;
  return (
    <Page title="Review">
      <Segmented
        label="Report"
        options={KINDS}
        value={kind}
        onChange={(k) => {
          setPickedId(null);
          setNotice(null);
          setParams(k === 'weekly' ? {} : { kind: k }, { replace: true });
        }}
      />
      <div role="status" aria-live="polite" className="empty:sr-only">
        {notice && <p>{notice}</p>}
      </div>
      {error && <Problem>{error}</Problem>}
      {records === null && !error ? (
        <p role="status" className="text-iron-2">
          Loading reports…
        </p>
      ) : report && shown ? (
        <div className="flex flex-col gap-4">
          {ofKind.length > 1 && (
            <div>
              <label htmlFor={pickId} className="font-semibold">
                Which report
              </label>
              <select
                id={pickId}
                className={field}
                value={shown.id}
                onChange={(e) => {
                  setPickedId(e.target.value);
                }}
              >
                {ofKind.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.data.content.title} ({periodText(r.data.period)})
                    {r === latest ? ', latest' : replacedBy(r, ofKind) ? ', archived' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          <ReportView
            key={shown.id}
            report={report}
            run={run}
            {...(replacement
              ? { archivedOn: shortDay(todayIn(new Date(replacement.data.createdAt))) }
              : {})}
          />
        </div>
      ) : (
        records !== null && (
          <p className="text-iron-2">
            No {kind} report for {selected.data.name} yet. Write the first one below.
          </p>
        )
      )}
      <WriteReport
        key={`${selected.id}-${kind}`}
        kind={kind}
        athleteId={selected.id}
        onUploaded={async (id, unverified) => {
          setPickedId(id);
          await load();
          setNotice(
            unverified.length === 0
              ? 'Report saved. Every number matched the facts.'
              : `Report saved. ${
                  unverified.length === 1
                    ? 'One number wasn’t'
                    : `${String(unverified.length)} numbers weren’t`
                } found in the facts; they’re flagged on the report.`,
          );
        }}
      />
      <NotesSection athleteId={selected.id} name={selected.data.name} />
    </Page>
  );
}
