/**
 * Test helper: writes a small but real .xlsx (zip of XML) from a cell list, so the reader and the
 * importer are tested against the same structure Excel produces, with no real training data.
 */
import { crc32, deflateRawSync } from 'node:zlib';

export type FixtureCell =
  | string
  | number
  | { date: number } // an Excel serial shown with a date format
  | { shared: string };

function zip(files: [string, string][]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const data = Buffer.from(text, 'utf8');
    const packed = deflateRawSync(data);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A workbook with the given sheets; each sheet is a map of A1 refs to values. */
export function makeXlsx(sheets: Record<string, Record<string, FixtureCell>>): Buffer {
  const shared: string[] = [];
  const sharedIndex = (s: string) => {
    const i = shared.indexOf(s);
    if (i !== -1) return i;
    shared.push(s);
    return shared.length - 1;
  };
  const names = Object.keys(sheets);
  const files: [string, string][] = [];
  names.forEach((name, i) => {
    const cells = Object.entries(sheets[name] ?? {})
      .map(([ref, v]) => {
        if (typeof v === 'number') return `<c r="${ref}"><v>${String(v)}</v></c>`;
        if (typeof v === 'string')
          return `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
        if ('date' in v) return `<c r="${ref}" s="1"><v>${String(v.date)}</v></c>`;
        return `<c r="${ref}" t="s"><v>${String(sharedIndex(v.shared))}</v></c>`;
      })
      .join('');
    files.push([
      `xl/worksheets/sheet${String(i + 1)}.xml`,
      `<?xml version="1.0"?><worksheet><sheetData><row>${cells}</row></sheetData></worksheet>`,
    ]);
  });
  files.push([
    'xl/workbook.xml',
    `<?xml version="1.0"?><workbook><sheets>${names
      .map(
        (n, i) => `<sheet name="${esc(n)}" sheetId="${String(i + 1)}" r:id="rId${String(i + 1)}"/>`,
      )
      .join('')}</sheets></workbook>`,
  ]);
  files.push([
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0"?><Relationships>${names
      .map(
        (_, i) =>
          `<Relationship Id="rId${String(i + 1)}" Target="worksheets/sheet${String(i + 1)}.xml"/>`,
      )
      .join('')}</Relationships>`,
  ]);
  files.push([
    'xl/styles.xml',
    '<?xml version="1.0"?><styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="m/d"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>',
  ]);
  files.push([
    'xl/sharedStrings.xml',
    `<?xml version="1.0"?><sst>${shared.map((s) => (s === '' ? '<si/>' : `<si><t>${esc(s)}</t></si>`)).join('')}</sst>`,
  ]);
  return zip(files);
}

/** Excel serial for a calendar date (1900 system). */
export function serialOf(date: string): number {
  return (Date.parse(`${date}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000;
}
