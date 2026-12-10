/**
 * The free-text "Past Data" sheet: columns read top to bottom, left to right. A date cell (or a
 * "03/27:" line) starts a session; lines like "Squat 185 3x5 @ RPE 4", "Bench 3x2 @ 185",
 * "Squat Single 275 RPE 8", "Chin-Ups 3x7,7,5(FAIL)" become its sets. "Cycle 3 Week 1" and
 * "Week 2" are labels; "Tuesday 10/21 did Wednesday 10/22" moves the next session's date.
 *
 * The sheet's date cells carry the wrong year for its first months, so the header's range
 * ("August 2025 to May 2026") decides the year of every month/day.
 */
import type { Unit } from '../../src/lib/commonSchemas.js';
import { addDays } from '../../src/lib/days.js';
import type { LoggedSet, Session, SessionEntry, SetTag } from '../../src/lib/schemas.js';
import { IMPORT_ATHLETE, loggedSet, type ImportContext } from './context.js';
import { findExercise } from './library.js';
import { stableId } from './report.js';
import { colName, type Sheet } from './xlsx.js';

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

export interface YearRule {
  startMonth: number;
  startYear: number;
  endYear: number;
}

/** "Past Data: August 2025 to May 2026" → months from August on are 2025, earlier ones 2026. */
export function yearRuleFrom(header: string): YearRule | null {
  const m = /([a-z]+)\s+(\d{4})\s+to\s+[a-z]+\s+(\d{4})/i.exec(header);
  if (!m) return null;
  const month = MONTHS.indexOf((m[1] ?? '').toLowerCase()) + 1;
  if (month === 0) return null;
  return { startMonth: month, startYear: Number(m[2]), endYear: Number(m[3]) };
}

export function dateFor(rule: YearRule, month: number, day: number): string {
  const year = month >= rule.startMonth ? rule.startYear : rule.endYear;
  return `${String(year)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export type ParsedLine =
  | { kind: 'header'; rule: YearRule }
  | { kind: 'label'; text: string }
  | { kind: 'date'; month: number; day: number; moved?: string }
  | {
      kind: 'exercise';
      name: string;
      groups: { load: number | null; reps: number[] }[];
      rpe?: number;
      tag: SetTag;
      missedLast: boolean;
      guesses: string[];
      notes: string[];
    }
  | { kind: 'unplaced'; reason: string };

const NUM = String.raw`\d+(?:\.\d+)?`;

/** The longest leading run of words that names a library exercise, and the rest of the line. */
function splitName(line: string): { name: string; rest: string } | null {
  const words = line.split(/\s+/);
  for (let k = Math.min(words.length, 6); k >= 1; k--) {
    // A name never ends in a symbol like "@" (which the name matcher would otherwise ignore).
    if (!/[a-z0-9]/i.test(words[k - 1] ?? '')) continue;
    const candidate = words.slice(0, k).join(' ');
    if (findExercise(candidate)) return { name: candidate, rest: words.slice(k).join(' ') };
  }
  const firstNumber = words.findIndex((w) => /\d/.test(w));
  if (firstNumber > 0) {
    return {
      name: words.slice(0, firstNumber).join(' '),
      rest: words.slice(firstNumber).join(' '),
    };
  }
  return null;
}

export function parsePastLine(raw: string): ParsedLine {
  const line = raw.replace(/\s+/g, ' ').trim();
  if (/^past data/i.test(line)) {
    const rule = yearRuleFrom(line);
    return rule ? { kind: 'header', rule } : { kind: 'label', text: line };
  }
  if (/^(cycle \d+ )?week \d+\b|^max cycle:?$|^cycle \d+/i.test(line))
    return { kind: 'label', text: line };
  const bare = /^(\d{1,2})\/(\d{1,2}):?$/.exec(line);
  if (bare) return { kind: 'date', month: Number(bare[1]), day: Number(bare[2]) };
  const moved = /^\w+day (\d{1,2})\/(\d{1,2}) did \w+day (\d{1,2})\/(\d{1,2})$/i.exec(line);
  if (moved) {
    return { kind: 'date', month: Number(moved[3]), day: Number(moved[4]), moved: line };
  }
  if (/\?\s*$/.test(line) && !/maybe/i.test(line)) {
    return {
      kind: 'unplaced',
      reason: 'A target with "?" (planned, not a record of what was done).',
    };
  }
  if (/\bskipped\b/i.test(line)) return { kind: 'unplaced', reason: 'Marked skipped.' };

  const guesses: string[] = [];
  const notes: string[] = [];
  let tag: SetTag = 'working';

  const warm = new RegExp(`^warm ?up (\\w+) @ ?(${NUM})$|^(\\w+) warm ?up @ ?(${NUM})$`, 'i').exec(
    line,
  );
  if (warm) {
    return {
      kind: 'exercise',
      name: warm[1] ?? warm[3] ?? '',
      groups: [{ load: Number(warm[2] ?? warm[4]), reps: [1] }],
      tag: 'last-warm-up',
      missedLast: false,
      guesses,
      notes,
    };
  }
  let text = line;
  const bonus = /^bonus pr /i.test(text);
  if (bonus) {
    text = text.replace(/^bonus pr /i, '');
    tag = 'top';
    notes.push('bonus PR');
  }

  const split = splitName(text);
  if (!split) return { kind: 'unplaced', reason: "Couldn't find an exercise name." };
  let rest = split.rest;

  let missedLast = /\bfail(ed)?\b/i.test(rest);
  // Notes in parentheses ("(form break)", "(did 5 reps, then 4)") are kept; "(FAIL)" marks a miss.
  rest = rest.replace(/\(([^)]*)\)?/g, (_, inner: string) => {
    if (/^fail$/i.test(inner.trim())) missedLast = true;
    else if (inner.trim()) notes.push(inner.trim());
    return ' ';
  });
  rest = rest.replace(/\bfail(ed)?\b( on \w+)?/gi, (m) => {
    if (m.length > 5) notes.push(m.trim());
    return ' ';
  });
  const did = new RegExp(`\\bdid (${NUM})\\b`, 'i').exec(rest);
  let actualLoad: number | null = null;
  if (did) {
    actualLoad = Number(did[1]);
    guesses.push(`Used the load actually lifted, ${String(actualLoad)}.`);
    rest = rest.replace(did[0], ' ');
  }
  for (const word of ['maybe 10?', 'overshot', 'true']) {
    const re = new RegExp(`\\b${word.replace('?', '\\?')}`, 'i');
    if (re.test(rest)) {
      if (word !== 'true') notes.push(word);
      rest = rest.replace(re, ' ');
    }
  }

  let rpe: number | undefined;
  const rpeMatch = new RegExp(`@?\\s*rpe\\s*(${NUM})(?:\\s*-\\s*(${NUM}))?,?`, 'i').exec(rest);
  if (rpeMatch) {
    const a = Number(rpeMatch[1]);
    const b = rpeMatch[2] === undefined ? a : Number(rpeMatch[2]);
    rpe = Math.round(((a + b) / 2) * 2) / 2;
    if (b !== a) guesses.push(`RPE ${String(a)}–${String(b)} logged as ${String(rpe)}.`);
    rest = rest.replace(rpeMatch[0], ' ');
  }

  const single = /\bsingle\b/i.test(rest);
  rest = rest.replace(/\bsingle\b/gi, ' ');

  const groups: { load: number | null; reps: number[] }[] = [];
  const groupRe = new RegExp(
    // A reps list ("6,6,5") stops before ", 220 1x4" (the start of the next group).
    `(?:(${NUM})\\s+)?(\\d+)\\s*x\\s*(${NUM}(?:\\s*[,-]\\s*${NUM}(?![\\d.])(?!\\s+\\d+\\s*x))*)(?:\\s*@\\s*(${NUM}))?(?:\\s+(${NUM})(?!\\s*x))?`,
    'gi',
  );
  for (const g of rest.matchAll(groupRe)) {
    const sets = Number(g[2]);
    const repsText = g[3] ?? '';
    const load = g[1] ?? g[4] ?? g[5];
    let reps: number[];
    if (repsText.includes('-') && !repsText.includes(',')) {
      const low = Number(repsText.split('-')[0]);
      reps = Array<number>(sets).fill(Math.floor(low));
      guesses.push(`Rep range ${repsText.replace(/\s/g, '')}: logged the low end, ${String(low)}.`);
    } else if (repsText.includes(',')) {
      reps = repsText.split(',').map((r) => Math.floor(Number(r)));
    } else reps = Array<number>(sets).fill(Math.floor(Number(repsText)));
    groups.push({ load: load === undefined ? null : Number(load), reps });
  }
  // A single with no "1x1": "Squat 305 RPE 10", "Deadlift 460 Fail", "Bench Single @ 205".
  if (groups.length === 0) {
    const loads = [...rest.matchAll(new RegExp(`(?:@\\s*)?(${NUM})`, 'g'))].map((m) =>
      Number(m[1]),
    );
    if (
      loads.length === 1 &&
      (single || rpe !== undefined || missedLast || bonus || rest.includes('@'))
    ) {
      groups.push({ load: loads[0] ?? null, reps: [1] });
    } else {
      return { kind: 'unplaced', reason: "Couldn't read sets × reps or a single." };
    }
  }
  if (actualLoad !== null) for (const g of groups) g.load = actualLoad;
  if (
    tag === 'working' &&
    groups.length === 1 &&
    groups[0]?.reps.length === 1 &&
    groups[0].reps[0] === 1
  ) {
    tag = 'top';
  }
  return {
    kind: 'exercise',
    name: split.name,
    groups,
    ...(rpe === undefined ? {} : { rpe }),
    tag,
    missedLast,
    guesses,
    notes,
  };
}

/** Sessions from the Past Data sheet. */
export function importPastData(
  ctx: ImportContext,
  file: string,
  sheet: Sheet,
  createdAt: string,
): { id: string; data: Session }[] {
  const sessions: { id: string; data: Session }[] = [];
  let rule: YearRule | null = null;
  for (let col = 1; col <= sheet.maxCol; col++) {
    let current: { id: string; data: Session } | null = null;
    let previousDate: string | null = null;
    let label = '';
    let pendingMoved: string | null = null;
    for (let row = 1; row <= sheet.maxRow; row++) {
      const ref = `${colName(col)}${String(row)}`;
      const cell = sheet.cells.get(ref);
      if (!cell) continue;
      const base = { file, sheet: sheet.name, cell: ref };
      let parsed: ParsedLine;
      if (cell.kind === 'date') {
        parsed = {
          kind: 'date',
          month: Number(cell.value.slice(5, 7)),
          day: Number(cell.value.slice(8, 10)),
        };
      } else parsed = parsePastLine(String(cell.value));
      const shown = cell.kind === 'date' ? cell.value : String(cell.value);

      if (parsed.kind === 'header') {
        rule = parsed.rule;
        ctx.report({
          ...base,
          text: shown,
          status: 'note',
          result: `Years: months from ${MONTHS[rule.startMonth - 1] ?? ''} are ${String(rule.startYear)}, earlier ones ${String(rule.endYear)}.`,
          reasons: [],
        });
        continue;
      }
      if (parsed.kind === 'label') {
        label =
          /week/i.test(parsed.text) && /cycle/i.test(label) && !/cycle/i.test(parsed.text)
            ? `${label.replace(/week.*$/i, '').trim()} ${parsed.text}`
            : parsed.text;
        ctx.report({
          ...base,
          text: shown,
          status: 'note',
          result: 'Label for the sessions below.',
          reasons: [],
        });
        continue;
      }
      if (parsed.kind === 'date') {
        if (!rule) {
          ctx.report({
            ...base,
            text: shown,
            status: 'unplaced',
            result: 'Left out.',
            reasons: ['No "August 2025 to May 2026" header seen yet, so the year is unknown.'],
          });
          continue;
        }
        if (parsed.moved) {
          pendingMoved = parsed.moved;
        }
        let date = dateFor(rule, parsed.month, parsed.day);
        const reasons: string[] = [];
        if (cell.kind === 'date' && date !== cell.value) {
          reasons.push(`The sheet says ${cell.value}; the header's range makes it ${date}.`);
        }
        if (previousDate && date < previousDate) {
          const nextMonth = dateFor(rule, (parsed.month % 12) + 1, parsed.day);
          if (nextMonth >= previousDate && nextMonth <= addDays(previousDate, 31)) {
            reasons.push(
              `${date} comes before the session above it; read it as ${nextMonth} (a month typo).`,
            );
            date = nextMonth;
          } else reasons.push(`${date} comes before the session above it; kept as written.`);
        }
        previousDate = date;
        const notes = [label, pendingMoved ?? ''].filter(Boolean).join('; ');
        pendingMoved = null;
        current = {
          id: stableId(file, sheet.name, ref, 'session'),
          data: {
            athleteId: IMPORT_ATHLETE,
            date,
            type: 'normal',
            entries: [],
            createdAt,
            ...(notes ? { notes: notes.slice(0, 1000) } : {}),
          },
        };
        sessions.push(current);
        ctx.report({
          ...base,
          text: shown,
          status: reasons.length ? 'guessed' : 'parsed',
          result: `Session on ${date}${notes ? ` (${notes})` : ''}`,
          reasons,
        });
        continue;
      }
      if (parsed.kind === 'unplaced') {
        ctx.report({
          ...base,
          text: shown,
          status: 'unplaced',
          result: 'Left out.',
          reasons: [parsed.reason],
        });
        continue;
      }
      if (!current) {
        ctx.report({
          ...base,
          text: shown,
          status: 'unplaced',
          result: 'Left out.',
          reasons: ['No date above this line.'],
        });
        continue;
      }
      const ex = ctx.exercise(parsed.name);
      const unit: Unit = ex.data.defaultUnit;
      const sets: LoggedSet[] = [];
      const total = parsed.groups.reduce((a, g) => a + g.reps.length, 0);
      let i = 0;
      for (const g of parsed.groups) {
        for (const reps of g.reps) {
          i += 1;
          const missed = parsed.missedLast && i === total;
          sets.push(
            loggedSet({
              load: g.load === null || g.load === 0 ? null : { value: g.load, unit },
              // Reps are reps done: a missed set loses its failed rep (coach, 2026-12-09).
              reps: missed ? Math.max(0, reps - 1) : reps,
              tag: parsed.tag,
              made: !missed,
              rpe: parsed.rpe,
            }),
          );
        }
      }
      const reasons = [...(ex.guess ? [ex.guess] : []), ...parsed.guesses];
      if (sets.some((s) => s.load === null) && ex.data.loadType !== 'bodyweight') {
        reasons.push('No weight written; logged without a load.');
      }
      const note = parsed.notes.join('; ').slice(0, 300);
      const entry: SessionEntry = { exerciseId: ex.id, sets, ...(note ? { note } : {}) };
      current.data.entries.push(entry);
      ctx.report({
        ...base,
        text: shown,
        status: reasons.length ? 'guessed' : 'parsed',
        result: `${ex.data.name}: ${sets.map((s) => `${s.load ? String(s.load.value) : 'BW'}×${String(s.reps)}${s.made ? '' : ' (missed)'}`).join(', ')}${parsed.rpe === undefined ? '' : ` @ RPE ${String(parsed.rpe)}`}`,
        reasons,
      });
    }
  }
  return sessions.filter((s) => s.data.entries.length > 0);
}
