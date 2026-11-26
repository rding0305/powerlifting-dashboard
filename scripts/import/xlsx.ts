/**
 * Reads an .xlsx workbook into plain cell grids (no dependency). Handles shared strings, inline
 * strings, numbers, booleans and date-formatted numbers (returned as calendar dates, because Excel
 * turns typed "8/6" into a date and the importer has to recover it).
 */
import { readZip } from './zip.js';

export type Cell =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'date'; value: string; serial: number }
  | { kind: 'bool'; value: boolean };

export interface Sheet {
  name: string;
  /** Cells by A1 reference ("B12"); empty cells are absent. */
  cells: Map<string, Cell>;
  /** Highest row and column (1-based) that hold a cell. */
  maxRow: number;
  maxCol: number;
}

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function unescapeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e.startsWith('#x') || e.startsWith('#X'))
      return String.fromCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith('#')) return String.fromCodePoint(Number(e.slice(1)));
    return ENTITY[e] ?? m;
  });
}

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:]+)="([^"]*)"/g)) out[m[1] ?? ''] = unescapeXml(m[2] ?? '');
  return out;
}

/** All text in <t> elements inside a fragment (rich-text runs are joined). */
export function sharedText(fragment: string): string {
  let out = '';
  // Phonetic guides (<rPh>) are not part of the cell's text.
  const plain = fragment.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  for (const m of plain.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) {
    out += unescapeXml(m[1] ?? '');
  }
  return out;
}

/** "B12" → { row: 12, col: 2 }. */
export function parseRef(ref: string): { row: number; col: number } {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) throw new Error(`Bad cell reference ${ref}`);
  let col = 0;
  for (const ch of m[1] ?? '') col = col * 26 + (ch.charCodeAt(0) - 64);
  return { row: Number(m[2]), col };
}

/** 2 → "B", 27 → "AA". */
export function colName(col: number): string {
  let s = '';
  for (let n = col; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function isDateFormat(code: string): boolean {
  // Drop quoted text, escapes and [colour]/[locale] parts, then look for date or time tokens.
  const bare = code.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
  return /[dmyhs]/i.test(bare);
}

/** Excel serial day → "YYYY-MM-DD" (1900 system; 1899-12-30 base absorbs the 1900 leap bug). */
export function serialToDate(serial: number, date1904 = false): string {
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(base + Math.floor(serial) * 86_400_000).toISOString().slice(0, 10);
}

function read(files: Map<string, Buffer>, name: string): string {
  const f = files.get(name);
  if (!f) throw new Error(`The workbook is missing ${name}.`);
  return f.toString('utf8');
}

export function readWorkbook(buf: Buffer): Sheet[] {
  const files = readZip(buf);
  const workbook = read(files, 'xl/workbook.xml');
  const date1904 = /<workbookPr\b[^>]*\bdate1904="(1|true)"/.test(workbook);

  const shared: string[] = [];
  if (files.has('xl/sharedStrings.xml')) {
    // <si/> (empty) must still take its index, or every later string shifts by one.
    for (const m of read(files, 'xl/sharedStrings.xml').matchAll(
      /<si\b[^>]*\/>|<si\b[^>]*>([\s\S]*?)<\/si>/g,
    )) {
      shared.push(sharedText(m[1] ?? ''));
    }
  }

  const dateStyles = new Set<number>();
  if (files.has('xl/styles.xml')) {
    const styles = read(files, 'xl/styles.xml');
    const custom = new Map<number, string>();
    for (const m of styles.matchAll(/<numFmt\b[^>]*\/?>/g)) {
      const a = attrs(m[0]);
      custom.set(Number(a['numFmtId']), a['formatCode'] ?? '');
    }
    const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '';
    [...xfs.matchAll(/<xf\b[^>]*\/?>/g)].forEach((m, index) => {
      const id = Number(attrs(m[0])['numFmtId'] ?? 0);
      const code = custom.get(id);
      if (BUILTIN_DATE_FORMATS.has(id) || (code !== undefined && isDateFormat(code))) {
        dateStyles.add(index);
      }
    });
  }

  const rels = new Map<string, string>();
  for (const m of read(files, 'xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*\/?>/g)) {
    const a = attrs(m[0]);
    rels.set(a['Id'] ?? '', a['Target'] ?? '');
  }

  const sheets: Sheet[] = [];
  for (const m of workbook.matchAll(/<sheet\b[^>]*\/?>/g)) {
    const a = attrs(m[0]);
    const target = rels.get(a['r:id'] ?? '') ?? '';
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const xml = read(files, path);
    const cells = new Map<string, Cell>();
    let maxRow = 0;
    let maxCol = 0;
    for (const c of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ca = attrs(c[1] ?? '');
      const ref = ca['r'];
      const body = c[2] ?? '';
      if (!ref) continue;
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let cell: Cell | null = null;
      const t = ca['t'] ?? 'n';
      if (t === 's' && v !== undefined) cell = { kind: 'string', value: shared[Number(v)] ?? '' };
      else if (t === 'inlineStr') cell = { kind: 'string', value: sharedText(body) };
      else if (t === 'str' && v !== undefined) cell = { kind: 'string', value: unescapeXml(v) };
      else if (t === 'b' && v !== undefined) cell = { kind: 'bool', value: v === '1' };
      else if (t === 'n' && v !== undefined && v.trim() !== '') {
        const n = Number(v);
        cell = dateStyles.has(Number(ca['s'] ?? 0))
          ? { kind: 'date', value: serialToDate(n, date1904), serial: n }
          : { kind: 'number', value: n };
      }
      if (!cell || (cell.kind === 'string' && cell.value.trim() === '')) continue;
      cells.set(ref, cell);
      const { row, col } = parseRef(ref);
      maxRow = Math.max(maxRow, row);
      maxCol = Math.max(maxCol, col);
    }
    sheets.push({ name: a['name'] ?? '', cells, maxRow, maxCol });
  }
  return sheets;
}
