/**
 * The review file: every row of the sheets with what the importer made of it. Self-contained
 * HTML (no scripts, no external files); every value from the sheets is escaped.
 */
import type { ImportBundle } from '../../src/lib/importBundle.js';
import type { RowReport, Status } from './report.js';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const LABEL: Record<Status, string> = {
  unplaced: 'Couldn’t place',
  guessed: 'Guessed',
  parsed: 'Read as written',
  note: 'Note',
};

const ORDER: Status[] = ['unplaced', 'guessed', 'parsed', 'note'];

export function reviewHtml(bundle: ImportBundle, reports: readonly RowReport[]): string {
  const count = (s: Status) => reports.filter((r) => r.status === s).length;
  const sets = bundle.sessions.reduce(
    (a, s) => a + s.data.entries.reduce((b, e) => b + e.sets.length, 0),
    0,
  );
  const merges = bundle.exercises
    .filter((e) => e.data.aliases.length > 0)
    .map(
      (e) =>
        `<li><b>${esc(e.data.name)}</b> also covers ${e.data.aliases.map(esc).join(', ')}</li>`,
    )
    .join('');
  const check = reports
    .filter((r) => r.reasons.some((x) => x.startsWith('Please check')))
    .map((r) => `<li>${esc(r.sheet)} ${esc(r.cell)}: ${esc(r.result)}</li>`)
    .join('');
  const sections = ORDER.map((status) => {
    const rows = reports
      .filter((r) => r.status === status)
      .map(
        (r) =>
          `<tr><td>${esc(r.file)}<br>${esc(r.sheet)} ${esc(r.cell)}</td><td><code>${esc(r.text)}</code></td><td>${esc(r.result)}</td><td>${r.reasons.map(esc).join('<br>')}</td></tr>`,
      )
      .join('');
    return `<section id="${status}"><h2>${LABEL[status]} (${String(count(status))})</h2>${
      rows
        ? `<table><thead><tr><th>Where</th><th>In the sheet</th><th>Imported as</th><th>Why</th></tr></thead><tbody>${rows}</tbody></table>`
        : '<p>None.</p>'
    }</section>`;
  }).join('');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Import review: ${esc(bundle.athlete.name)}</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif;line-height:1.45}
body{max-width:1100px;margin:0 auto;padding:16px}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{border-bottom:1px solid #8884;padding:6px;text-align:left;vertical-align:top}
code{white-space:pre-wrap;word-break:break-word}
nav a{margin-right:12px}
</style></head><body>
<h1>Import review: ${esc(bundle.athlete.name)}</h1>
<p>${String(bundle.blocks.length)} blocks, ${String(bundle.sessions.length)} sessions (${String(sets)} sets), ${String(bundle.meets.length)} meet${bundle.meets.length === 1 ? '' : 's'}, ${String(bundle.exercises.length)} exercises. Nothing is saved until you upload the import file in More → Import.</p>
<nav>${ORDER.map((s) => `<a href="#${s}">${LABEL[s]}: ${String(count(s))}</a>`).join('')}</nav>
<h2>Please check first</h2>
<p>Past days with nothing in the RPE or Velocity column. They're imported as done; if any wasn't, say so and it will be planned only.</p>
<ul>${check || '<li>None.</li>'}</ul>
<h2>Exercise names merged</h2><ul>${merges || '<li>None.</li>'}</ul>
${sections}
</body></html>
`;
}
