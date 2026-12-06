import { createHash, randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { sessionSchema } from '../../src/lib/schemas.js';
import {
  BACKUP_ORDER,
  backupLines,
  BackupError,
  isEmpty,
  parseBackup,
  restoreRecords,
  verifyRecords,
} from './backup.js';
import { loadKeyring } from './crypto.js';
import { MemoryBackend } from './memoryBackend.js';
import { recordBackup } from './settings.js';
import { KINDS, RecordStore, type RawRecord, type RecordBackend } from './store.js';

const NOW = new Date('2026-11-23T12:00:00Z');
const key = () => randomBytes(32).toString('base64');
const keys = { DATA_KEY_V1: key(), ID_HMAC_KEY: key() };
const ring = loadKeyring(keys);

/** One of every kind, shaped like the real records. */
async function seed(store: RecordStore) {
  await store.put('athlete', {
    id: 'athleteA',
    data: { name: 'Sample Lifter', unit: 'lb', timedRep: 'last', archived: false },
  });
  await store.put('exercise', {
    id: 'exSquat',
    data: {
      name: 'Low Bar Squat',
      aliases: ['LB Squat'],
      role: 'competition',
      lift: 'squat',
      primary: ['quads', 'glutes'],
      secondary: ['adductors'],
      loadType: 'barbell',
      defaultUnit: 'lb',
    },
  });
  await store.put('block', {
    id: 'blockA',
    data: {
      athleteId: 'athleteA',
      name: 'Mesocycle 4',
      type: 'strength',
      startDate: '2026-11-23',
      weeks: 3,
      daysPerWeek: 4,
      status: 'active',
      days: [
        {
          week: 1,
          day: 2,
          date: '2026-11-25',
          items: [
            {
              id: 'rxA',
              exerciseId: 'exSquat',
              sets: 3,
              reps: { kind: 'fixed', n: 4 },
              load: { kind: 'weight', weight: { value: 272.5, unit: 'lb' } },
              tag: 'back-off',
            },
          ],
        },
      ],
    },
  });
  await store.put('meet', {
    id: 'meetA',
    data: { athleteId: 'athleteA', date: '2026-09-19', name: 'Fall Open' },
  });
  await store.put('note', {
    id: 'noteA',
    data: { athleteId: 'athleteA', text: 'pulls sumo', createdAt: NOW.toISOString() },
  });
  await store.put('report', {
    id: 'reportA',
    data: {
      athleteId: 'athleteA',
      period: { from: '2026-11-16', to: '2026-11-22' },
      content: {
        kind: 'weekly',
        title: 'Week of November 16',
        headline: 'A steady week.',
        summary: 'Every planned day was done.',
        sections: [],
        steps: [{ id: 'keep-going', text: 'Keep the plan as it is.' }],
        askAbout: [],
      },
      unverified: [],
      decisions: { 'keep-going': 'done' },
      createdAt: NOW.toISOString(),
    },
  });
  const session = (date: string, load: number) => ({
    athleteId: 'athleteA',
    date,
    type: 'normal',
    notes: 'felt quick',
    createdAt: NOW.toISOString(),
    entries: [
      {
        exerciseId: 'exSquat',
        sets: [
          { load: { value: load, unit: 'lb' }, reps: 4, repTime: 1.1, tag: 'back-off', made: true },
        ],
      },
    ],
  });
  await store.putMany('session', [
    { id: 'sessionA', data: session('2026-11-20', 270), month: '2026-11' },
    { id: 'sessionB', data: session('2026-10-02', 262.5), month: '2026-10' },
  ]);
  await store.put('settings', { id: 'settings', data: { sessionEpoch: 2 } });
  await recordBackup(store, NOW);
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const asHex = (r: RawRecord) => ({ ...r, iv: hex(r.iv), ct: hex(r.ct), tag: hex(r.tag) });

async function backupOf(store: RecordStore): Promise<string> {
  let text = '';
  for await (const line of backupLines(store, NOW)) text += line;
  return text;
}

/** Rewrite record lines and recompute the checksum, as a careful attacker could. */
function rewrite(text: string, edit: (lines: string[]) => string[]): string {
  const lines = text.slice(0, -1).split('\n');
  const manifest = JSON.parse(lines.pop() ?? '') as Record<string, unknown>;
  const body = `${edit(lines).join('\n')}\n`;
  manifest['sha256'] = createHash('sha256').update(body).digest('hex');
  return `${body}${JSON.stringify(manifest)}\n`;
}

async function sourceBackup() {
  const backend = new MemoryBackend();
  const store = new RecordStore(backend, ring, () => NOW);
  await seed(store);
  return { backend, text: await backupOf(store) };
}

/** Restore behaves the same on every backend: memory always, real MongoDB when configured. */
function restoreContract(name: string, emptyBackend: () => Promise<RecordBackend>) {
  describe(`restore on ${name}`, () => {
    it('round-trips: every record comes back byte for byte and decrypts', async () => {
      const { backend: source, text } = await sourceBackup();
      const parsed = parseBackup(text);
      const target = await emptyBackend();
      const counts = await restoreRecords(target, parsed.records, ring);
      expect(counts).toEqual({
        settings: 2,
        athlete: 1,
        exercise: 1,
        block: 1,
        meet: 1,
        note: 1,
        idea: 0,
        target: 0,
        session: 2,
        day: 0,
        report: 1,
        push: 0,
      });

      for (const original of source.records.values()) {
        const [copy] = await target.getMany(original.kind, [original._id]);
        // Compare bytes, not types: MongoDB returns Buffers where memory keeps Uint8Arrays.
        expect(copy && asHex(copy)).toEqual(asHex(original));
      }
      // The app reads the restored data like the original, month filter included.
      const restored = new RecordStore(target, ring);
      const november = await restored.list('session', sessionSchema, {
        months: ['2026-11'],
      });
      expect(november.map((t) => t.data.date)).toEqual(['2026-11-20']);
    });

    it('refuses a database that already has data, and writes nothing', async () => {
      const { text } = await sourceBackup();
      const target = await emptyBackend();
      const store = new RecordStore(target, ring);
      await store.put('note', {
        id: 'existing',
        data: { athleteId: 'x', text: 'already here', createdAt: NOW.toISOString() },
      });
      await expect(restoreRecords(target, parseBackup(text).records, ring)).rejects.toThrow(
        'already has data',
      );
      expect(await target.getMany('session', ['sessionA'])).toEqual([]);
    });
  });
}

restoreContract('memory', () => Promise.resolve(new MemoryBackend()));

const mongoUri = process.env['MONGODB_TEST_URI'];
if (!mongoUri && process.env['REQUIRE_MONGO_TESTS']) {
  throw new Error('REQUIRE_MONGO_TESTS is set but MONGODB_TEST_URI is not: refusing to skip.');
}
if (mongoUri) {
  const { MongoClient } = await import('mongodb');
  const { MongoBackend } = await import('./mongoBackend.js');
  const client = await new MongoClient(mongoUri).connect();
  const names: string[] = [];
  restoreContract('mongodb', () => {
    const name = `test_restore_${randomBytes(4).toString('hex')}`;
    names.push(name);
    return Promise.resolve(new MongoBackend(client.db(name)));
  });
  afterAll(async () => {
    for (const name of names) await client.db(name).dropDatabase();
    await client.close();
  });
}

describe('backup file checks', () => {
  it('describes itself: header, one line per record, manifest with counts and checksum', async () => {
    const { text } = await sourceBackup();
    const lines = text.trimEnd().split('\n');
    expect(JSON.parse(lines[0] ?? '')).toEqual({
      type: 'header',
      format: 'powerlifting-backup',
      version: 1,
      createdAt: NOW.toISOString(),
    });
    expect(lines).toHaveLength(1 + 10 + 1);
    const parsed = parseBackup(text);
    expect(parsed.manifest.records).toBe(10);
    expect(parsed.manifest.counts.session).toBe(2);
  });

  it('keeps every record encrypted: no name, exercise or note in the file', async () => {
    const { text } = await sourceBackup();
    for (const plain of [
      'Sample Lifter',
      'Low Bar Squat',
      'pulls sumo',
      'felt quick',
      'A steady week',
    ]) {
      expect(text).not.toContain(plain);
    }
  });

  it('writes reference kinds before sessions, and every kind exactly once', async () => {
    expect([...BACKUP_ORDER].sort()).toEqual([...KINDS].sort());
    const { text } = await sourceBackup();
    const kinds = text
      .trimEnd()
      .split(/\n/)
      .map((l) => (JSON.parse(l) as { kind?: string }).kind);
    expect(kinds.indexOf('athlete')).toBeLessThan(kinds.indexOf('session'));
  });

  it('still reads a backup made before a kind existed (no count for it in the manifest)', async () => {
    const backend = new MemoryBackend();
    const store = new RecordStore(backend, ring, () => NOW);
    await seed(store);
    await store.delete('meet', ['meetA']);
    const text = await backupOf(store);
    const nl = String.fromCharCode(10);
    const lines = text.slice(0, -1).split(nl);
    const manifest = JSON.parse(lines.pop() ?? '') as { counts: Record<string, number> };
    delete manifest.counts['meet'];
    const legacy = `${lines.join(nl)}${nl}${JSON.stringify(manifest)}${nl}`;
    expect(parseBackup(legacy).manifest.counts.meet).toBe(0);
  });

  it('backs up an empty database', async () => {
    const text = await backupOf(new RecordStore(new MemoryBackend(), ring));
    expect(parseBackup(text).records).toEqual([]);
  });

  it('refuses a file changed after it was made', async () => {
    const { text } = await sourceBackup();
    const i = text.indexOf('"ct":"') + 8;
    const changed = `${text.slice(0, i)}${text[i] === 'A' ? 'B' : 'A'}${text.slice(i + 1)}`;
    expect(() => parseBackup(changed)).toThrow("checksum doesn't match");
  });

  it('refuses a truncated file: cut mid-line or missing the manifest', async () => {
    const { text } = await sourceBackup();
    expect(() => parseBackup(text.slice(0, text.length - 40))).toThrow('ends part-way');
    const withoutManifest = text.slice(0, text.slice(0, -1).lastIndexOf('\n') + 1);
    expect(() => parseBackup(withoutManifest)).toThrow('manifest is missing');
  });

  it('refuses counts that disagree with the manifest even when the checksum is redone', async () => {
    const { text } = await sourceBackup();
    const dropped = rewrite(text, (lines) => lines.slice(0, -1));
    expect(() => parseBackup(dropped)).toThrow("counts don't match");
  });

  it('refuses a JSON export or any other file', () => {
    expect(() => parseBackup('{"format":"powerlifting-export"}\n')).toThrow("isn't a backup");
    expect(() => parseBackup('')).toThrow("isn't a backup");
  });

  it('catches a ciphertext moved onto another record, even with a recomputed checksum', async () => {
    const { text } = await sourceBackup();
    const swapped = rewrite(text, (lines) => {
      const sessions = lines
        .map((l, i) => [l, i] as const)
        .filter(([l]) => l.includes('"kind":"session"'));
      const [a, b] = sessions;
      if (!a || !b) throw new Error('setup');
      const ct = (l: string) => /"ct":"[^"]*"/.exec(l)?.[0] ?? '';
      const tag = (l: string) => /"tag":"[^"]*"/.exec(l)?.[0] ?? '';
      const iv = (l: string) => /"iv":"[^"]*"/.exec(l)?.[0] ?? '';
      const moved = a[0]
        .replace(ct(a[0]), ct(b[0]))
        .replace(tag(a[0]), tag(b[0]))
        .replace(iv(a[0]), iv(b[0]));
      return lines.map((l, i) => (i === a[1] ? moved : l));
    });
    expect(() => verifyRecords(parseBackup(swapped).records, ring)).toThrow("didn't decrypt");
  });
});

describe('verifying with keys', () => {
  it('decrypts and validates every record with the right keys', async () => {
    const { text } = await sourceBackup();
    expect(verifyRecords(parseBackup(text).records, ring).session).toBe(2);
  });

  it('names the data key when it is wrong', async () => {
    const { text } = await sourceBackup();
    const wrong = loadKeyring({ DATA_KEY_V1: key(), ID_HMAC_KEY: keys.ID_HMAC_KEY });
    expect(() => verifyRecords(parseBackup(text).records, wrong)).toThrow(
      'Check DATA_KEY_V1 against your password manager',
    );
  });

  it('names a missing key version', async () => {
    const backend = new MemoryBackend();
    const v2 = loadKeyring({ ...keys, DATA_KEY_V2: key() });
    await seed(new RecordStore(backend, v2, () => NOW));
    const text = await backupOf(new RecordStore(backend, v2));
    expect(() => verifyRecords(parseBackup(text).records, ring)).toThrow('needs DATA_KEY_V2');
  });

  it('restores with a different ID_HMAC_KEY: record ids are random, not derived from it', async () => {
    const { text } = await sourceBackup();
    const otherIds = loadKeyring({ DATA_KEY_V1: keys.DATA_KEY_V1, ID_HMAC_KEY: key() });
    expect(verifyRecords(parseBackup(text).records, otherIds).athlete).toBe(1);
  });

  it('refuses a record that decrypts but is not a valid record of its kind', async () => {
    const backend = new MemoryBackend();
    const store = new RecordStore(backend, ring, () => NOW);
    await store.put('athlete', { id: 'bad', data: { name: '' } });
    const text = await backupOf(store);
    expect(() => verifyRecords(parseBackup(text).records, ring)).toThrow(BackupError);
  });

  it('reports an empty database as empty, and a seeded one as not', async () => {
    const backend = new MemoryBackend();
    expect(await isEmpty(backend)).toBe(true);
    await seed(new RecordStore(backend, ring));
    expect(await isEmpty(backend)).toBe(false);
  });
});
