import { describe, expect, it } from 'vitest';
import { makeXlsx, serialOf } from './testXlsx.js';
import { colName, parseRef, readWorkbook, serialToDate, sharedText, unescapeXml } from './xlsx.js';
import { readZip, ZipError } from './zip.js';

describe('readWorkbook', () => {
  const book = makeXlsx({
    'Mesocycle 1': {
      A1: { date: serialOf('2026-09-21') },
      B2: 'Weight',
      A3: { shared: 'Bench' },
      B3: '195, 205',
      C3: 1,
      D3: { date: serialOf('2026-08-06') }, // Excel's version of a typed "8/6"
      E3: '0.78s & fast',
    },
    'Past Data': { A1: 'Squat 185 3x5 @ RPE 4' },
  });

  it('reads sheets in order with their names', () => {
    expect(readWorkbook(book).map((s) => s.name)).toEqual(['Mesocycle 1', 'Past Data']);
  });

  it('reads shared and inline strings, numbers and date-formatted numbers', () => {
    const [sheet] = readWorkbook(book);
    expect(sheet?.cells.get('A1')).toEqual({
      kind: 'date',
      value: '2026-09-21',
      serial: serialOf('2026-09-21'),
    });
    expect(sheet?.cells.get('A3')).toEqual({ kind: 'string', value: 'Bench' });
    expect(sheet?.cells.get('B3')).toEqual({ kind: 'string', value: '195, 205' });
    expect(sheet?.cells.get('C3')).toEqual({ kind: 'number', value: 1 });
    expect(sheet?.cells.get('D3')).toMatchObject({ kind: 'date', value: '2026-08-06' });
    expect(sheet?.cells.get('E3')).toEqual({ kind: 'string', value: '0.78s & fast' });
    expect(sheet?.maxRow).toBe(3);
    expect(sheet?.maxCol).toBe(5);
  });

  it('refuses a damaged file and a file that is not a zip', () => {
    const broken = Buffer.from(book);
    broken[60] = (broken[60] ?? 0) ^ 0xff; // inside the first entry's compressed data
    expect(() => readWorkbook(broken)).toThrow();
    expect(() => readZip(Buffer.from('not a spreadsheet at all, just text'))).toThrow(ZipError);
  });
});

describe('shared strings', () => {
  it('keeps indexes right after an empty <si/>', () => {
    const book = makeXlsx({
      S: { A1: { shared: '' }, A2: { shared: 'Bench' }, A3: { shared: 'Squat' } },
    });
    const [sheet] = readWorkbook(book);
    expect(sheet?.cells.get('A2')).toEqual({ kind: 'string', value: 'Bench' });
    expect(sheet?.cells.get('A3')).toEqual({ kind: 'string', value: 'Squat' });
  });

  it('leaves phonetic runs out of the text', () => {
    expect(sharedText('<t>Bench</t><rPh sb="0" eb="1"><t>ベンチ</t></rPh>')).toBe('Bench');
    expect(sharedText('<r><t>Ben</t></r><r><t xml:space="preserve">ch</t></r>')).toBe('Bench');
  });
});

describe('helpers', () => {
  it('converts Excel serials to dates, with the 1900 system', () => {
    expect(serialToDate(45658)).toBe('2025-01-01');
    expect(serialToDate(serialOf('2026-11-26'))).toBe('2026-11-26');
  });

  it('parses and prints cell references', () => {
    expect(parseRef('Q37')).toEqual({ row: 37, col: 17 });
    expect(parseRef('AA1')).toEqual({ row: 1, col: 27 });
    expect(colName(17)).toBe('Q');
    expect(colName(27)).toBe('AA');
  });

  it('unescapes XML entities, numeric ones too', () => {
    expect(unescapeXml('a &amp; b &lt;c&gt; &#233; &#x2212;')).toBe('a & b <c> é −');
  });
});
