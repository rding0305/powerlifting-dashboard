/**
 * npm run import:sheets -- --athlete=Raymond --unit=lb <workbook.xlsx> [more.xlsx]
 *
 * Reads the coach's workbooks locally and writes two files to private/ (git-ignored, never
 * deployed): import-<athlete>-<day>.json to upload in More → Import, and
 * import-review-<athlete>-<day>.html listing every row as read, guessed or left out. Nothing is
 * sent anywhere; no keys are needed.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { todayIn } from '../src/lib/dates.js';
import { buildImport } from './import/build.js';
import { reviewHtml } from './import/reviewHtml.js';

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
}

function main(): void {
  const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const athlete = arg('athlete');
  const unit = arg('unit') ?? 'lb';
  if (files.length === 0 || !athlete || (unit !== 'lb' && unit !== 'kg')) {
    process.stderr.write(
      'Usage: npm.cmd run import:sheets -- --athlete=<name> [--unit=lb|kg] <workbook.xlsx> [...]\n',
    );
    process.exitCode = 1;
    return;
  }
  const now = new Date();
  const today = arg('today') ?? todayIn(now);
  const { bundle, reports } = buildImport(
    files.map((f) => ({ name: basename(f), buffer: readFileSync(f) })),
    { athleteName: athlete, unit, today, createdAt: now.toISOString() },
  );
  mkdirSync('private', { recursive: true });
  const slug = athlete.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const jsonPath = join('private', `import-${slug}-${today}.json`);
  const htmlPath = join('private', `import-review-${slug}-${today}.html`);
  writeFileSync(jsonPath, `${JSON.stringify(bundle)}\n`, 'utf8');
  writeFileSync(htmlPath, reviewHtml(bundle, reports), 'utf8');
  const by = (s: string) => reports.filter((r) => r.status === s).length;
  process.stdout.write(
    `${String(bundle.blocks.length)} blocks, ${String(bundle.sessions.length)} sessions, ${String(bundle.meets.length)} meets, ${String(bundle.exercises.length)} exercises\n` +
      `rows: ${String(by('parsed'))} read, ${String(by('guessed'))} guessed, ${String(by('unplaced'))} left out, ${String(by('note'))} notes\n` +
      `review: ${htmlPath}\nupload: ${jsonPath}\n`,
  );
}

main();
