/**
 * One report on Review: what it says, then what to do about it. Steps take Done or Not now (with
 * an optional reason the next report reads); set questions take an answer; suggested changes show
 * before → after and apply to the plan with one tap, and undo while the day is still as Apply
 * left it. An archived review (a newer one of the same block replaced it) is read-only.
 */
import { useId, useState, type ReactNode } from 'react';
import { ApiError } from '../../app/api';
import { Button, Problem } from '../../app/ui';
import type { ReportRecord } from '../../lib/reports';
import { field } from '../plan/shared';
import { periodText } from './format';

export type ReviewOp =
  | { op: 'decide'; stepId: string; decision: 'done' | 'notnow' | null; reason?: string }
  | { op: 'answer'; setId: string; answer: string }
  | { op: 'apply'; changeId: string }
  | { op: 'undo'; changeId: string };

const STATUS = {
  good: { label: 'Good', bar: 'bg-plate-green' },
  watch: { label: 'Watch', bar: 'bg-plate-yellow' },
  act: { label: 'Act', bar: 'bg-plate-red' },
} as const;

const LIKELIHOOD = {
  supported: 'Supported',
  plausible: 'Plausible',
  speculative: 'Speculative',
  unlikely: 'Unlikely',
} as const;

const SINCE = { done: 'Done', open: 'Still open', unknown: 'Can’t tell' } as const;

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}

const list = 'flex flex-col divide-y divide-hairline rounded-lg bg-surface';

export function ReportView({
  report,
  run,
  archivedOn,
}: {
  report: ReportRecord;
  /** Sends one Review write; resolves when it's saved (and the report reloaded). */
  run: (op: ReviewOp) => Promise<void>;
  /** When a newer review of the same block replaced this one ("Nov 27"): read-only. */
  archivedOn?: string;
}) {
  const c = report.content;
  const readOnly = archivedOn !== undefined;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});

  async function send(key: string, op: ReviewOp, after?: () => void) {
    setBusy(key);
    setError(null);
    try {
      await run(op);
      after?.();
    } catch (e) {
      setError({
        key,
        message: e instanceof ApiError ? e.message : 'That didn’t save. Try again.',
      });
    } finally {
      setBusy(null);
    }
  }
  const errorFor = (key: string) =>
    error?.key === key ? <Problem>{error.message}</Problem> : null;

  return (
    <article className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h2 className="text-lead font-semibold">{c.title}</h2>
        <p className="text-small text-iron-2">{periodText(report.period)}</p>
        {readOnly && (
          <p className="rounded-lg bg-surface px-4 py-3">
            Archived {archivedOn}: a newer review of this block replaced it. It’s kept to read; act
            on the newest one.
          </p>
        )}
        {report.unverified.length > 0 && (
          <Problem>
            {report.unverified.length === 1
              ? 'One number wasn’t'
              : `${String(report.unverified.length)} numbers weren’t`}{' '}
            found in the facts: {report.unverified.join(', ')}. Check them before acting on them.
          </Problem>
        )}
        <p className="font-semibold">{c.headline}</p>
        <p>{c.summary}</p>
      </header>

      {c.sections.map((s, i) => (
        <section
          key={i}
          className="flex gap-3"
          aria-label={`${s.heading}: ${STATUS[s.status].label}`}
        >
          <span
            aria-hidden="true"
            className={`w-1 shrink-0 rounded-full ${STATUS[s.status].bar}`}
          />
          <div className="flex flex-col gap-2">
            <h3 className="font-semibold">
              {s.heading}{' '}
              <span className="text-small font-normal text-iron-2">· {STATUS[s.status].label}</span>
            </h3>
            {s.paragraphs.map((p, j) => (
              <p key={j}>{p}</p>
            ))}
          </div>
        </section>
      ))}

      {c.progressed.length > 0 && (
        <Part title="Progressed">
          <ul className="list-disc pl-5">
            {c.progressed.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </Part>
      )}
      {c.stalled.length > 0 && (
        <Part title="Stalled">
          <ul className="list-disc pl-5">
            {c.stalled.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </Part>
      )}

      {c.steps.length > 0 && (
        <Part title="Steps">
          <ol className={list}>
            {c.steps.map((s, i) => {
              const decision = report.decisions[s.id];
              const why = report.reasons[s.id];
              const key = `step-${s.id}`;
              return (
                <li key={s.id} className="flex flex-col gap-2 px-4 py-3">
                  <p>
                    <span className="font-semibold tabular-nums">{i + 1}. </span>
                    {s.text}
                  </p>
                  {s.why && <p className="text-small text-iron-2">{s.why}</p>}
                  {decision ? (
                    <div className="flex flex-wrap items-center gap-x-3">
                      <p className="font-semibold">
                        {decision === 'done' ? 'Done' : 'Not now'}
                        {why && <span className="font-normal text-iron-2">: {why}</span>}
                      </p>
                      {!readOnly && (
                        <Button
                          kind="subtle"
                          disabled={busy !== null}
                          onClick={() =>
                            void send(key, { op: 'decide', stepId: s.id, decision: null })
                          }
                        >
                          Change
                        </Button>
                      )}
                    </div>
                  ) : readOnly ? (
                    <p className="text-small text-iron-2">Not decided</p>
                  ) : reasonFor === s.id ? (
                    <div className="flex flex-col gap-2">
                      <label htmlFor={`${key}-reason`} className="text-small font-semibold">
                        Why not now? (optional; the next report reads it)
                      </label>
                      <input
                        id={`${key}-reason`}
                        className={field}
                        maxLength={300}
                        value={reason}
                        onChange={(e) => {
                          setReason(e.target.value);
                        }}
                      />
                      <div className="flex gap-2">
                        <Button
                          disabled={busy !== null}
                          onClick={() =>
                            void send(
                              key,
                              {
                                op: 'decide',
                                stepId: s.id,
                                decision: 'notnow',
                                ...(reason.trim() ? { reason: reason.trim() } : {}),
                              },
                              () => {
                                setReasonFor(null);
                                setReason('');
                              },
                            )
                          }
                        >
                          Save Not now
                        </Button>
                        <Button
                          kind="quiet"
                          onClick={() => {
                            setReasonFor(null);
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <Button
                        disabled={busy !== null}
                        onClick={() =>
                          void send(key, { op: 'decide', stepId: s.id, decision: 'done' })
                        }
                      >
                        Done
                      </Button>
                      <Button
                        kind="quiet"
                        disabled={busy !== null}
                        onClick={() => {
                          setReasonFor(s.id);
                          setReason('');
                        }}
                      >
                        Not now
                      </Button>
                    </div>
                  )}
                  {errorFor(key)}
                </li>
              );
            })}
          </ol>
        </Part>
      )}

      {c.changes.length > 0 && (
        <Part title="Suggested changes">
          {!readOnly && (
            <p className="text-small text-iron-2">
              Apply edits the planned day; logged sessions are never changed. Undo works while the
              day is still as Apply left it.
            </p>
          )}
          <ul className={list}>
            {c.changes.map((ch) => {
              const view = report.changeViews[ch.id];
              const applied = report.applied[ch.id];
              const key = `change-${ch.id}`;
              return (
                <li key={ch.id} className="flex flex-col gap-2 px-4 py-3">
                  {view && <p className="text-small text-iron-2">{view.where}</p>}
                  {view && (
                    <p className="tabular-nums">
                      <span className="text-iron-2 line-through decoration-iron-2/60">
                        {view.before}
                      </span>
                      <span aria-hidden="true"> → </span>
                      <span className="sr-only"> becomes </span>
                      <span className="font-semibold">{view.after}</span>
                    </p>
                  )}
                  <p className="text-small">{ch.why}</p>
                  {readOnly ? (
                    <p className="font-semibold">{applied ? 'Applied' : 'Not applied'}</p>
                  ) : applied ? (
                    <div className="flex flex-wrap items-center gap-x-3">
                      <p className="font-semibold">Applied</p>
                      <Button
                        kind="quiet"
                        disabled={busy !== null}
                        onClick={() => void send(key, { op: 'undo', changeId: ch.id })}
                      >
                        {busy === key ? 'Undoing…' : 'Undo'}
                      </Button>
                    </div>
                  ) : (
                    <div>
                      <Button
                        disabled={busy !== null}
                        onClick={() => void send(key, { op: 'apply', changeId: ch.id })}
                      >
                        {busy === key ? 'Applying…' : 'Apply'}
                      </Button>
                    </div>
                  )}
                  {errorFor(key)}
                </li>
              );
            })}
          </ul>
        </Part>
      )}

      {c.askAbout.length > 0 && (
        <Part title="Sets to explain">
          <ul className={list}>
            {c.askAbout.map((a) => {
              const key = `ask-${a.setId}`;
              const saved = report.answers[a.setId] ?? '';
              const value = answers[a.setId] ?? saved;
              return (
                <li key={a.setId} className="flex flex-col gap-2 px-4 py-3">
                  <p className="text-small tabular-nums text-iron-2">{report.asked[a.setId]}</p>
                  {readOnly ? (
                    <>
                      <p className="font-semibold">{a.question}</p>
                      <p className={saved ? '' : 'text-iron-2'}>{saved || 'Not answered'}</p>
                    </>
                  ) : (
                    <>
                      <label htmlFor={key} className="font-semibold">
                        {a.question}
                      </label>
                      <textarea
                        id={key}
                        rows={2}
                        maxLength={500}
                        className={`${field} py-2`}
                        value={value}
                        onChange={(e) => {
                          setAnswers({ ...answers, [a.setId]: e.target.value });
                        }}
                      />
                      <div className="flex items-center gap-3">
                        <Button
                          kind="quiet"
                          disabled={busy !== null || value.trim() === saved}
                          onClick={() =>
                            void send(key, { op: 'answer', setId: a.setId, answer: value.trim() })
                          }
                        >
                          Save answer
                        </Button>
                        {saved && value.trim() === saved && (
                          <span className="text-small text-iron-2">Saved</span>
                        )}
                      </div>
                    </>
                  )}
                  {errorFor(key)}
                </li>
              );
            })}
          </ul>
        </Part>
      )}

      {c.questions.length > 0 && (
        <Part title="Questions">
          <ul className="list-disc pl-5">
            {c.questions.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        </Part>
      )}

      {c.explanations.length > 0 && (
        <Part title="Possible explanations">
          <ul className={list}>
            {c.explanations.map((e, i) => (
              <li key={i} className="flex flex-col gap-1 px-4 py-3">
                <p className="font-semibold">
                  {e.title}{' '}
                  <span className="text-small font-normal text-iron-2">
                    · {LIKELIHOOD[e.likelihood]}
                  </span>
                </p>
                <p>
                  <span className="font-semibold">For: </span>
                  {e.evidence}
                </p>
                <p>
                  <span className="font-semibold">Against: </span>
                  {e.against}
                </p>
                <p className="text-small text-iron-2">What would settle it: {e.check}</p>
              </li>
            ))}
          </ul>
        </Part>
      )}

      {c.sinceLast.length > 0 && (
        <Part title="Since the last report">
          <ul className={list}>
            {c.sinceLast.map((s, i) => (
              <li key={i} className="flex flex-col gap-1 px-4 py-3">
                <p>
                  <span className="font-semibold">{SINCE[s.status]}: </span>
                  {s.item}
                </p>
                <p className="text-small text-iron-2">{s.note}</p>
              </li>
            ))}
          </ul>
        </Part>
      )}

      {c.gaps.length > 0 && (
        <Part title="What the data couldn’t show">
          <ul className="list-disc pl-5 text-iron-2">
            {c.gaps.map((g, i) => (
              <li key={i}>{g}</li>
            ))}
          </ul>
        </Part>
      )}
    </article>
  );
}
