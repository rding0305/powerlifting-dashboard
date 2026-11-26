/**
 * One block sheet ("Mesocycle 4", "Peak Cycle 3", "Max Out"): columns A–E, G–K, M–Q, S–W are
 * weeks 1–4; inside a week column, each date starts a training day whose rows follow its header
 * row (Weight | Sets | Reps | RPE…). Days on or before `today` become logged sessions and planned
 * days; later days are planned only. A "MEET DAY" section becomes a meet and its attempts.
 */
import type { Unit } from '../../src/lib/commonSchemas.js';
import type {
  Block,
  LoggedSet,
  Meet,
  PlannedDay,
  Prescription,
  Session,
  SessionEntry,
  SetTag,
} from '../../src/lib/schemas.js';
import { readEffort, readLoads, readReps } from './cells.js';
import { IMPORT_ATHLETE, loggedSet, type ImportContext } from './context.js';
import { findExercise } from './library.js';
import { stableId } from './report.js';
import { colName, type Cell, type Sheet } from './xlsx.js';

export interface SheetImport {
  block: { id: string; data: Block } | null;
  /**
   * `evidence`: something was written in the RPE / Velocity column that day. The sheet is plan
   * and log in one, so a past day with only the planned numbers may not have been done.
   */
  sessions: { id: string; data: Session; evidence: boolean }[];
  meets: { id: string; data: Meet }[];
}

interface RowIn {
  row: number;
  cells: (Cell | undefined)[];
}

interface DayIn {
  week: number;
  day: number;
  date: string;
  ref: string;
  unit: Unit | null;
  rows: RowIn[];
}

interface MeetIn {
  label: string;
  ref: string;
  col0: number;
  rows: RowIn[];
}

const BLOCK_TYPES: [RegExp, Block['type']][] = [
  [/pivot/i, 'pivot'],
  [/acclimation|volume|hypertrophy/i, 'hypertrophy'],
  [/peak/i, 'peaking'],
  [/deload/i, 'deload'],
  [/max/i, 'max-test'],
  [/prep|meso|strength/i, 'strength'],
];

export function blockTypeFor(name: string): Block['type'] {
  return BLOCK_TYPES.find(([re]) => re.test(name))?.[1] ?? 'strength';
}

const text = (c: Cell | undefined): string =>
  c === undefined ? '' : c.kind === 'date' ? c.value : String(c.value);

/** True when a neighbouring row's name means the same library exercise. */
function sameExercise(name: string, libraryName: string): boolean {
  if (!name) return false;
  return (findExercise(name)?.name ?? name.trim()) === libraryName;
}

const isHeader = (c: Cell | undefined) =>
  c?.kind === 'string' && /^weight(\s*\(kg\))?$/i.test(c.value.trim());

function describe(sets: LoggedSet[]): string {
  if (sets.length === 0) return 'nothing logged';
  const times = sets.filter((s) => s.repTime !== undefined).length;
  const rpes = sets.filter((s) => s.rpe !== undefined).length;
  const missed = sets.filter((s) => !s.made).length;
  return [
    `logged ${String(sets.length)} set${sets.length === 1 ? '' : 's'}`,
    rpes ? `${String(rpes)} with RPE` : '',
    times ? `${String(times)} timed` : '',
    missed ? `${String(missed)} missed` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

function collect(sheet: Sheet): { days: DayIn[]; meets: MeetIn[]; notes: RowIn[] } {
  const days: DayIn[] = [];
  const meets: MeetIn[] = [];
  const notes: RowIn[] = [];
  for (let col0 = 1, week = 1; col0 <= sheet.maxCol; col0 += 6, week++) {
    let day: DayIn | null = null;
    let meet: MeetIn | null = null;
    let dayNumber = 0;
    for (let row = 1; row <= sheet.maxRow; row++) {
      const cells = [0, 1, 2, 3, 4].map((i) =>
        sheet.cells.get(`${colName(col0 + i)}${String(row)}`),
      );
      const [first, second] = cells;
      if (cells.every((c) => c === undefined)) continue;
      if (first?.kind === 'date') {
        dayNumber += 1;
        day = {
          week,
          day: dayNumber,
          date: first.value,
          ref: `${colName(col0)}${String(row)}`,
          unit: null,
          rows: [],
        };
        meet = null;
        days.push(day);
        continue;
      }
      if (first?.kind === 'string' && /meet day/i.test(first.value)) {
        meet = { label: first.value, ref: `${colName(col0)}${String(row)}`, col0, rows: [] };
        day = null;
        meets.push(meet);
        continue;
      }
      if (isHeader(second)) {
        if (day && /kg/i.test(text(second))) day.unit = 'kg';
        continue;
      }
      if (meet) meet.rows.push({ row, cells });
      else if (day) day.rows.push({ row, cells });
      else notes.push({ row, cells });
    }
  }
  return { days, meets, notes };
}

export function importBlockSheet(
  ctx: ImportContext,
  file: string,
  sheet: Sheet,
  createdAt: string,
): SheetImport {
  const { days, meets: meetsIn, notes } = collect(sheet);
  const blockId = stableId(file, sheet.name, 'block');
  const where = (row: number, col: string) => ({
    file,
    sheet: sheet.name,
    cell: `${col}${String(row)}`,
  });
  const rowText = (r: RowIn) => r.cells.map(text).filter(Boolean).join(' | ');

  for (const n of notes) {
    ctx.report({
      ...where(n.row, 'A'),
      text: rowText(n),
      status: 'note',
      result: 'Not under a dated day; kept as a note on the block.',
      reasons: [],
    });
  }

  const plannedDays: PlannedDay[] = [];
  const sessions: SheetImport['sessions'] = [];

  for (const day of days) {
    const items: Prescription[] = [];
    const entries: SessionEntry[] = [];
    const logged = day.date <= ctx.today;
    const evidence = day.rows.some((r) => r.cells[4] !== undefined);
    const named = day.rows.map((r) => {
      const raw = r.cells[0]?.kind === 'string' ? r.cells[0].value.trim() : '';
      const lwu = /\bLWU\b/i.test(raw);
      return { r, raw, lwu, name: raw.replace(/\bLWU\b/i, '').trim() };
    });
    const maxTest = named.some((n) => n.lwu);
    const seenLwu = new Set<string>();
    const dayNotes: string[] = [];

    named.forEach(({ r, raw, lwu, name }, index) => {
      const ref = `${colName(1 + (day.week - 1) * 6)}${String(r.row)}`;
      const base = { file, sheet: sheet.name, cell: ref, text: rowText(r) };
      if (!name) {
        ctx.report({
          ...base,
          status: 'unplaced',
          result: 'Left out.',
          reasons: ['This row has no exercise name.'],
        });
        return;
      }
      if (r.cells.slice(1).every((c) => c === undefined) && !findExercise(name)) {
        ctx.report({
          ...base,
          status: 'note',
          result: 'Only text on this row; kept as a note.',
          reasons: [],
        });
        dayNotes.push(name);
        return;
      }
      const ex = ctx.exercise(name);
      const reasons: string[] = ex.guess ? [ex.guess] : [];
      const notesOut: string[] = [];
      const unit: Unit = day.unit ?? ex.data.defaultUnit;
      const loads = readLoads(r.cells[1], unit, ex.data.loadType === 'bodyweight');
      const setsCell = r.cells[2];
      let setsN = setsCell?.kind === 'number' ? Math.max(1, Math.floor(setsCell.value)) : 0;
      if (setsN === 0) {
        setsN = Math.max(1, loads.value.loads.length);
        reasons.push(`No set count; used ${String(setsN)}.`);
      }
      const ramp = loads.value.loads.length > 1 && setsN === 1;
      const k = Math.min(30, ramp ? loads.value.loads.length : setsN);
      const reps = readReps(r.cells[3], k);
      const effort = readEffort(r.cells[4], k);
      reasons.push(
        // A blank weight on a future day is normal ("work up to it"), not worth a note.
        ...loads.guesses.filter((g) => logged || !g.startsWith('No weight written')),
        ...reps.guesses,
        ...effort.guesses,
      );
      notesOut.push(...loads.notes, ...effort.notes);

      // Tags: last warm-up, attempts after it, top single + back-offs, ramps.
      const lift = ex.data.lift ?? ex.data.name;
      const next = named[index + 1];
      const prev = named[index - 1];
      const single = reps.value.kind === 'fixed' && reps.value.perSet.every((x) => x === 1);
      let tag: SetTag = 'working';
      if (lwu) {
        tag = 'last-warm-up';
        seenLwu.add(lift);
      } else if (maxTest && seenLwu.has(lift) && single) tag = 'attempt';
      else if (effort.value.opener) tag = 'top';
      else if (single && !ramp && next && sameExercise(next.name, ex.data.name)) tag = 'top';
      else if (prev && !prev.lwu && sameExercise(prev.name, ex.data.name)) {
        const prevSingle = prev.r.cells[3]?.kind === 'number' && prev.r.cells[3].value === 1;
        if (prevSingle) tag = 'back-off';
      }

      if (reps.value.kind === 'unknown') {
        ctx.report({
          ...base,
          status: 'unplaced',
          result: 'Left out.',
          reasons: [...reasons, 'No reps, so nothing to plan or log.'],
        });
        return;
      }
      const prescriptionId = stableId(file, sheet.name, ref, 'rx');
      const firstLoad = loads.value.loads[0];
      const note = notesOut.join('; ').slice(0, 300);
      items.push({
        id: prescriptionId,
        exerciseId: ex.id,
        sets: k,
        reps:
          reps.value.kind === 'fixed'
            ? { kind: 'fixed', n: Math.max(1, reps.value.perSet[0] ?? 1) }
            : reps.value.kind === 'range'
              ? { kind: 'range', min: reps.value.min, max: reps.value.max }
              : { kind: 'amrap' },
        load: firstLoad ? { kind: 'weight', weight: firstLoad } : { kind: 'open' },
        tag,
        ...(note ? { note } : {}),
      });

      const sets: LoggedSet[] = [];
      if (logged && !effort.value.skipped) {
        const bodyweight = ex.data.loadType === 'bodyweight';
        if (loads.value.loads.length === 0 && !bodyweight) {
          reasons.push('No weight recorded on a past day, so this row counts as planned only.');
        } else {
          for (let i = 0; i < k; i++) {
            const load = loads.value.loads[Math.min(i, loads.value.loads.length - 1)] ?? null;
            let n: number | undefined;
            const per = effort.value.repsPerSet;
            if (per) n = per[i];
            else if (reps.value.kind === 'fixed')
              n = reps.value.perSet[i] ?? reps.value.perSet[reps.value.perSet.length - 1];
            else if (reps.value.kind === 'range') {
              n = reps.value.min;
              if (i === 0)
                reasons.push(`Actual reps not written; logged the low end, ${String(n)}.`);
            } else if (i === k - 1) n = effort.value.amrapReps;
            if (n === undefined) {
              if (reps.value.kind === 'amrap')
                reasons.push('AMRAP result not written; set left out.');
              continue;
            }
            const rpe = effort.value.rpe.length === 1 ? effort.value.rpe[0] : effort.value.rpe[i];
            const setTag: SetTag = ramp ? (i === k - 1 ? 'top' : 'working') : tag;
            sets.push(
              loggedSet({
                load,
                reps: n,
                tag: setTag,
                made: !(effort.value.missedLast === true && i === k - 1),
                rpe,
                repTime: effort.value.repTimes[i],
              }),
            );
          }
        }
        if (sets.length > 0)
          entries.push({ exerciseId: ex.id, prescriptionId, sets, ...(note ? { note } : {}) });
      } else if (effort.value.skipped) {
        reasons.push('Marked skipped; planned only.');
      }
      ctx.report({
        ...base,
        status: reasons.length > 0 ? 'guessed' : 'parsed',
        result: `${raw} → ${ex.data.name}, ${String(k)} × ${
          reps.value.kind === 'fixed' ? String(reps.value.perSet[0]) : reps.value.kind
        }${firstLoad ? ` @ ${String(firstLoad.value)} ${firstLoad.unit}` : ''} (${tag}); ${
          logged ? describe(sets) : 'planned (future day)'
        }`,
        reasons,
      });
    });

    plannedDays.push({ week: day.week, day: day.day, date: day.date, items });
    if (logged && entries.length > 0) {
      const id = stableId(file, sheet.name, day.ref, 'session');
      if (!evidence) {
        ctx.report({
          file,
          sheet: sheet.name,
          cell: day.ref,
          text: day.date,
          status: 'guessed',
          result: `Day ${day.date} imported as done.`,
          reasons: [
            'Please check: nothing in the RPE or Velocity column this day, so these may be the planned numbers rather than what was done. Remove the session in the app if it was not done.',
          ],
        });
      }
      sessions.push({
        evidence,
        id,
        data: {
          athleteId: IMPORT_ATHLETE,
          date: day.date,
          planned: { blockId, week: day.week, day: day.day },
          type: maxTest ? 'max-test' : 'normal',
          entries,
          createdAt,
          ...(dayNotes.length > 0 ? { notes: dayNotes.join('; ').slice(0, 1000) } : {}),
        },
      });
    }
  }

  // Meet day: "Squat:" / "Bench:" / "Deadlift:" then "155kg | Pass".
  const meets: SheetImport['meets'] = [];
  const year = days[0]?.date.slice(0, 4) ?? ctx.today.slice(0, 4);
  for (const m of meetsIn) {
    const md = /(\d{1,2})\/(\d{1,2})/.exec(m.label);
    const date = md
      ? `${year}-${md[1]?.padStart(2, '0') ?? ''}-${md[2]?.padStart(2, '0') ?? ''}`
      : null;
    if (!date) {
      ctx.report({
        file,
        sheet: sheet.name,
        cell: m.ref,
        text: m.label,
        status: 'unplaced',
        result: 'Left out.',
        reasons: ['No date in the meet heading.'],
      });
      continue;
    }
    const entries: SessionEntry[] = [];
    let current: SessionEntry | null = null;
    for (const r of m.rows) {
      const label = text(r.cells[0]).trim();
      const liftName = /^(squat|bench|deadlift):?$/i.exec(label);
      if (liftName) {
        current = { exerciseId: ctx.exercise(liftName[1] ?? '').id, sets: [] };
        entries.push(current);
        continue;
      }
      const kg = /^(\d+(?:\.\d+)?)\s*kg$/i.exec(label);
      const result = text(r.cells[1]).trim().toLowerCase();
      const ref = `${colName(m.col0)}${String(r.row)}`;
      if (current && kg && (result === 'pass' || result === 'fail')) {
        current.sets.push(
          loggedSet({
            load: { value: Number(kg[1]), unit: 'kg' },
            reps: 1,
            tag: 'attempt',
            made: result === 'pass',
          }),
        );
        ctx.report({
          file,
          sheet: sheet.name,
          cell: ref,
          text: `${label} | ${text(r.cells[1])}`,
          status: 'parsed',
          result: `Meet attempt ${label}, ${result === 'pass' ? 'good lift' : 'no lift'}`,
          reasons: [],
        });
      } else {
        ctx.report({
          file,
          sheet: sheet.name,
          cell: ref,
          text: label,
          status: 'unplaced',
          result: 'Left out.',
          reasons: ['Not an attempt line (weight in kg and Pass or Fail).'],
        });
      }
    }
    const meetId = stableId(file, sheet.name, m.ref, 'meet');
    meets.push({ id: meetId, data: { athleteId: IMPORT_ATHLETE, date, name: 'Meet' } });
    const withSets = entries.filter((e) => e.sets.length > 0);
    if (date <= ctx.today && withSets.length > 0) {
      sessions.push({
        evidence: true,
        id: stableId(file, sheet.name, m.ref, 'session'),
        data: { athleteId: IMPORT_ATHLETE, date, type: 'meet', entries: withSets, createdAt },
      });
    }
  }

  if (plannedDays.length === 0) return { block: null, sessions, meets };
  const dates = plannedDays.map((d) => d.date ?? '').sort();
  const anyFuture = plannedDays.some((d) => (d.date ?? '') > ctx.today);
  const anyPast = plannedDays.some((d) => (d.date ?? '') <= ctx.today);
  const goal = notes.map(rowText).join('; ').slice(0, 300);
  const block: Block = {
    athleteId: IMPORT_ATHLETE,
    name: sheet.name.slice(0, 60),
    type: blockTypeFor(sheet.name),
    startDate: dates[0] ?? ctx.today,
    weeks: Math.max(...plannedDays.map((d) => d.week)),
    daysPerWeek: Math.max(...plannedDays.map((d) => d.day)),
    status: anyFuture ? (anyPast ? 'active' : 'draft') : 'done',
    days: plannedDays,
    ...(goal ? { goal } : {}),
    ...(meets[0] ? { meetId: meets[0].id } : {}),
  };
  return { block: { id: blockId, data: block }, sessions, meets };
}
