/**
 * Reading one spreadsheet row's cells: loads, sets, reps and the "RPE or Velocity" column.
 *
 * Every function returns what it read plus `guesses` (readable reasons, shown in the review file)
 * and never throws on odd text: anything it can't place is reported, not dropped.
 */
import type { Unit } from '../../src/lib/commonSchemas.js';
import type { Cell } from './xlsx.js';

export interface Read<T> {
  value: T;
  guesses: string[];
  notes: string[];
}

const read = <T>(value: T, guesses: string[] = [], notes: string[] = []): Read<T> => ({
  value,
  guesses,
  notes,
});

/** Text in parentheses, removed from the string and returned as notes. */
function takeParens(text: string): { rest: string; notes: string[] } {
  const notes: string[] = [];
  const rest = text
    .replace(/\(([^)]*)\)?/g, (_, inner: string) => {
      if (inner.trim()) notes.push(inner.trim());
      return ' ';
    })
    .trim();
  return { rest, notes };
}

const num = (s: string): number | null => {
  const t = s.trim();
  return /^\d*\.?\d+$/.test(t) ? Number(t) : null;
};

/** A month/day pair from a cell Excel turned into a date ("8/6" → [8, 6]). */
export function mangledPair(cell: Cell): [number, number] | null {
  if (cell.kind !== 'date') return null;
  return [Number(cell.value.slice(5, 7)), Number(cell.value.slice(8, 10))];
}

export interface LoadRead {
  /** One entry per listed load (a ramp "205, 215, 225" is three). Null: bodyweight only. */
  loads: ({ value: number; unit: Unit } | null)[];
}

/** The Weight cell. `unit` is the column's or exercise's unit. */
export function readLoads(cell: Cell | undefined, unit: Unit, bodyweight: boolean): Read<LoadRead> {
  if (!cell) {
    return bodyweight
      ? read({ loads: [null] })
      : read({ loads: [] }, ['No weight written for this row.']);
  }
  if (cell.kind === 'number') {
    if (cell.value === 0) return read({ loads: [null] }, [], ['bodyweight']);
    if (cell.value > 2000) {
      const digits = String(cell.value);
      if (/^\d{6}$/.test(digits)) {
        const a = Number(digits.slice(0, 3));
        const b = Number(digits.slice(3));
        return read(
          {
            loads: [
              { value: a, unit },
              { value: b, unit },
            ],
          },
          [
            `Read ${digits} as two loads, ${String(a)} then ${String(b)} (looks like a missing comma).`,
          ],
        );
      }
      return read({ loads: [] }, [`Weight ${digits} is too large to be real; left out.`]);
    }
    return read({ loads: [{ value: cell.value, unit }] });
  }
  if (cell.kind !== 'string') return read({ loads: [] }, ['Weight cell is not a number or text.']);

  const { rest, notes } = takeParens(cell.value);
  let text = rest;
  const guesses: string[] = [];
  let u = unit;
  if (/kg\b/i.test(text)) {
    u = 'kg';
    text = text.replace(/kg\b/gi, '');
  }
  if (/^\s*\d*\.?\d+\s*s\s*$/i.test(text)) {
    // "60s": a pair of 60s dumbbells, entered per hand.
    text = text.replace(/s\s*$/i, '');
    notes.push('per hand');
  }
  const parts = text
    .split(/[,/]/)
    .map((p) => p.trim())
    .filter(Boolean);
  const values = parts.map(num);
  if (values.length === 0 || values.some((v) => v === null)) {
    return read({ loads: [] }, [`Couldn't read the weight "${cell.value}".`], notes);
  }
  if (text.includes('/')) guesses.push(`Read "${cell.value}" as one load per set.`);
  return read(
    { loads: (values as number[]).map((v) => (v === 0 ? null : { value: v, unit: u })) },
    guesses,
    notes,
  );
}

export type RepsRead =
  | { kind: 'fixed'; perSet: number[] }
  | { kind: 'range'; min: number; max: number }
  | { kind: 'amrap' }
  | { kind: 'unknown' };

/** The Reps cell, for a row of `sets` sets. */
export function readReps(cell: Cell | undefined, sets: number): Read<RepsRead> {
  if (!cell) return read({ kind: 'unknown' }, ['No reps written for this row.']);
  if (cell.kind === 'number') {
    const n = Math.floor(cell.value);
    const guesses =
      n === cell.value ? [] : [`Rounded ${String(cell.value)} reps down to ${String(n)}.`];
    return read({ kind: 'fixed', perSet: Array<number>(Math.max(1, sets)).fill(n) }, guesses);
  }
  const pair = mangledPair(cell);
  if (pair) {
    const [a, b] = pair;
    const shown = `${String(a)}/${String(b)}`;
    if (b - a >= 2) {
      return read({ kind: 'range', min: a, max: b }, [
        `Excel turned "${String(a)}-${String(b)}" into a date; read it as a ${String(a)}–${String(b)} rep range.`,
      ]);
    }
    return read({ kind: 'fixed', perSet: sets === 2 ? [a, b] : Array<number>(sets).fill(a) }, [
      sets === 2
        ? `Excel turned "${shown}" into a date; read it as ${String(a)} then ${String(b)} reps.`
        : `Excel turned "${shown}" into a date; read it as ${String(a)} reps per set (unsure).`,
    ]);
  }
  if (cell.kind !== 'string') return read({ kind: 'unknown' }, ['Reps cell is not readable.']);
  const t = cell.value.trim();
  if (/^(amrap|failure)$/i.test(t)) return read({ kind: 'amrap' });
  const parts = t.split(/,/).map((p) => num(p));
  if (parts.length > 0 && parts.every((p) => p !== null)) {
    const values = parts;
    const floored = values.map(Math.floor);
    const guesses = floored.some((v, i) => v !== values[i])
      ? [`Half reps in "${t}" rounded down.`]
      : [];
    if (values.length !== sets) {
      guesses.push(`"${t}" lists ${String(values.length)} sets but the row says ${String(sets)}.`);
    }
    return read({ kind: 'fixed', perSet: floored }, guesses);
  }
  const range = /^(\d+)\s*-\s*(\d+)$/.exec(t);
  if (range) return read({ kind: 'range', min: Number(range[1]), max: Number(range[2]) });
  return read({ kind: 'unknown' }, [`Couldn't read the reps "${t}".`]);
}

export interface EffortRead {
  /** RPE per set (index = set); a single value means every set. */
  rpe: (number | undefined)[];
  /** Concentric rep time per set, seconds. */
  repTimes: (number | undefined)[];
  /** Reps achieved on an AMRAP set, when written in this column. */
  amrapReps?: number;
  /** Reps per set written here ("did 5 then 3"). */
  repsPerSet?: number[];
  /** The last set was missed. */
  missedLast?: boolean;
  /** Nothing was done ("skipped"). */
  skipped?: boolean;
  /** An opener or practice attempt. */
  opener?: boolean;
}

const roundHalf = (n: number) => Math.round(n * 2) / 2;
const isRpe = (n: number) => n >= 1 && n <= 10 && Number.isInteger(n * 2);

/** The "RPE or Velocity" cell for a row of `sets` sets. */
export function readEffort(cell: Cell | undefined, sets: number): Read<EffortRead> {
  const out: EffortRead = { rpe: [], repTimes: [] };
  if (!cell) return read(out);
  if (cell.kind === 'number') {
    if (isRpe(cell.value)) out.rpe = [cell.value];
    else out.repTimes = [cell.value];
    return read(out);
  }
  const pair = mangledPair(cell);
  if (pair) {
    const [a, b] = pair;
    if (sets === 2) {
      out.rpe = [a, b];
      return read(out, [
        `Excel turned "${String(a)}/${String(b)}" into a date; read RPE ${String(a)} then ${String(b)}.`,
      ]);
    }
    out.rpe = [roundHalf((a + b) / 2)];
    return read(out, [
      `Excel turned "${String(a)}-${String(b)}" into a date; read it as RPE ${String(a)}–${String(b)}, logged as ${String(out.rpe[0])}.`,
    ]);
  }
  if (cell.kind !== 'string') return read(out);

  const original = cell.value.trim();
  const guesses: string[] = [];
  const notes: string[] = [];
  const lower = original.toLowerCase();

  if (/^(skipped|forgot to do them)$/.test(lower)) {
    out.skipped = true;
    return read(out, [], [original]);
  }
  if (/^opener$/.test(lower)) {
    out.opener = true;
    return read(out, [], ['opener']);
  }
  if (/^(failed|fail)$/.test(lower)) {
    out.missedLast = true;
    return read(out);
  }

  // "N reps …": an AMRAP result, possibly with an RPE and a note.
  const repsMatch = /(\d+)\s*reps?\b/i.exec(original);
  const leadingCount = /^(\d+)\s*,\s*(?!\d*\.\d)(.+)$/.exec(original); // "17, go to 57.5 next time"
  if (repsMatch || leadingCount) {
    out.amrapReps = Number(repsMatch ? repsMatch[1] : leadingCount?.[1]);
    const rpe = /rpe\s*(\d+(?:\.\d+)?)/i.exec(original);
    if (rpe) out.rpe = [Number(rpe[1])];
    notes.push(original);
    return read(out, guesses, notes);
  }

  // "did 5 then 3": reps per set.
  const did = /^did\s+(\d+)\s+then\s+(\d+)$/i.exec(original);
  if (did) {
    out.repsPerSet = [Number(did[1]), Number(did[2])];
    return read(out);
  }

  // RPE ranges with optional notes: "RPE 6-8, try 240 next time", "6-8, …", "5-5.5".
  const range = /^(?:rpe\s*)?(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\b(.*)$/i.exec(original);
  if (range && !/s\b/.test(range[1] ?? '')) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    if (isRpe(roundHalf(a)) && isRpe(roundHalf(b))) {
      out.rpe = [roundHalf((a + b) / 2)];
      guesses.push(`RPE ${String(a)}–${String(b)} logged as ${String(out.rpe[0])}.`);
      const rest = (range[3] ?? '').replace(/^[\s,]+/, '');
      if (rest) notes.push(rest);
      return read(out, guesses, notes);
    }
  }

  // "RPE 9", "7 (8 truly)", "8 (actual was 7.5)", "7(1.142s)", "8,1.220", times lists.
  const { rest, notes: inParens } = takeParens(original.replace(/^rpe\s*/i, ''));
  for (const inner of inParens) {
    const time = /^(\d*\.\d+)\s*s$/i.exec(inner);
    const truly = /(\d+(?:\.\d+)?)\s*truly|actual(?: was)?\s*(\d+(?:\.\d+)?)/i.exec(inner);
    if (time) out.repTimes = [Number(time[1])];
    else if (truly) {
      out.rpe = [Number(truly[1] ?? truly[2])];
      guesses.push(`Used the actual RPE ${String(out.rpe[0])} from "${original}".`);
    } else notes.push(inner);
  }
  const positional = /^(.*?)\s+1st set,\s*(.*?)\s+3rd set$/i.exec(rest);
  if (positional) {
    const a = num((positional[1] ?? '').replace(/s$/i, ''));
    const c = num((positional[2] ?? '').replace(/s$/i, ''));
    out.repTimes = [a ?? undefined, undefined, c ?? undefined];
    return read(out, guesses, notes);
  }
  const tokens = rest.split(',').map((t) => t.trim());
  const times: (number | undefined)[] = [];
  let sawTime = false;
  for (const token of tokens) {
    if (token === '') {
      times.push(undefined);
      continue;
    }
    const timed = /^(\d*\.?\d+)\s*s$/i.exec(token);
    const value = timed ? Number(timed[1]) : num(token);
    if (value === null) {
      notes.push(token);
      continue;
    }
    const looksLikeTime = timed !== null || !isRpe(value) || /\.\d{2,}/.test(token);
    if (looksLikeTime) {
      times.push(value);
      sawTime = true;
    } else if (out.rpe.length === 0 && times.length === 0) out.rpe = [value];
    else notes.push(token);
  }
  while (times.length > 0 && times[times.length - 1] === undefined) times.pop();
  if (sawTime) {
    // A single time after an RPE ("8,1.220") belongs to the top set like "7(1.142s)".
    out.repTimes = out.repTimes.length > 0 && times.length === 0 ? out.repTimes : times;
  }
  if (out.repTimes.length > sets && sets > 0) {
    guesses.push(
      `${String(out.repTimes.length)} rep times for ${String(sets)} sets; extra times kept in the note.`,
    );
    notes.push(`times: ${out.repTimes.join(', ')}`);
    out.repTimes = out.repTimes.slice(0, sets);
  }
  return read(out, guesses, notes);
}
