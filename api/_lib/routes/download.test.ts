import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseBackup, verifyRecords } from '../backup.js';
import { loadKeyring } from '../crypto.js';
import { MemoryBackend } from '../memoryBackend.js';
import { createSessionToken, SESSION_COOKIE } from '../session.js';
import { readLastBackupAt, readSettings } from '../settings.js';
import { RecordStore } from '../store.js';
import { makeDownloadHandler } from './download.js';

const NOW = new Date('2026-11-23T12:00:00Z');
const ring = loadKeyring({
  DATA_KEY_V1: randomBytes(32).toString('base64'),
  ID_HMAC_KEY: randomBytes(32).toString('base64'),
});
const secret = randomBytes(32);

let backend: MemoryBackend;
let store: RecordStore;
let handler: ReturnType<typeof makeDownloadHandler>;
let cookie: string;

beforeEach(async () => {
  backend = new MemoryBackend();
  store = new RecordStore(backend, ring, () => NOW);
  handler = makeDownloadHandler({ config: { sessionSecret: secret }, store, now: () => NOW });
  cookie = `${SESSION_COOKIE}=${await createSessionToken(secret, 0, NOW)}`;
  await store.put('athlete', {
    id: 'athleteA',
    data: { name: 'Sample Lifter', unit: 'lb', timedRep: 'last', archived: false },
  });
  await store.putMany(
    'session',
    Array.from({ length: 3000 }, (_, i) => ({
      id: `session${String(i).padStart(13, '0')}`,
      month: '2026-11',
      data: {
        athleteId: 'athleteA',
        date: '2026-11-20',
        type: 'normal',
        notes: `session ${String(i)}`,
        createdAt: NOW.toISOString(),
        entries: [
          {
            exerciseId: 'exSquat',
            sets: [
              {
                load: { value: 100 + (i % 1000), unit: 'lb' },
                reps: 2,
                tag: 'working',
                made: true,
              },
            ],
          },
        ],
      },
    })),
  );
});

const get = (action: string, withCookie = true, method = 'GET') =>
  handler(
    new Request(`https://lifting.example.test/api/download?action=${action}`, {
      method,
      headers: withCookie ? { cookie } : {},
    }),
  );

describe('downloads', () => {
  it('need a session', async () => {
    expect((await get('export', false)).status).toBe(401);
    expect((await get('backup', false)).status).toBe(401);
  });

  it('answer only GET and known actions', async () => {
    expect((await get('backup', true, 'POST')).status).toBe(405);
    expect((await get('everything')).status).toBe(404);
  });
});

describe('JSON export', () => {
  it('streams every session as a dated attachment, never sent to a cache', async () => {
    const res = await get('export');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="powerlifting-export-2026-11-23.json"',
    );
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = JSON.parse(await res.text()) as {
      format: string;
      athlete: { id: string; name: string }[];
      session: { entries: { sets: { load: { value: number } }[] }[] }[];
    };
    expect(body.format).toBe('powerlifting-export');
    expect(body.athlete).toEqual([
      expect.objectContaining({ id: 'athleteA', name: 'Sample Lifter' }),
    ]);
    expect(body.session).toHaveLength(3000);
    expect(body.session[0]?.entries[0]?.sets[0]?.load.value).toBe(100);
    expect(Object.keys(body)).not.toContain('settings');
  });

  it('fails the download, rather than ending it short, when a record is damaged', async () => {
    const raw = backend.records.get('session0000000002000');
    if (!raw) throw new Error('setup');
    raw.ct[0] = (raw.ct[0] ?? 0) ^ 1;
    const res = await get('export');
    expect(res.status).toBe(200);
    await expect(res.text()).rejects.toThrow();
  });
});

describe('encrypted backup', () => {
  it('streams a backup the restore accepts, and remembers when it was made', async () => {
    expect(await readLastBackupAt(store)).toBeNull();
    const res = await get('backup');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="powerlifting-backup-2026-11-23.jsonl"',
    );
    expect(res.headers.get('content-type')).toBe('application/x-ndjson; charset=utf-8');
    const parsed = parseBackup(await res.text());
    expect(parsed.manifest.counts).toMatchObject({ athlete: 1, session: 3000 });
    expect(verifyRecords(parsed.records, ring).session).toBe(3000);
    expect(await readLastBackupAt(store)).toBe(NOW.toISOString());
  });

  it('never rewrites the settings record, so it cannot undo signing out everywhere', async () => {
    await store.put('settings', { id: 'settings', data: { sessionEpoch: 4 } });
    const before = structuredClone(backend.records.get('settings'));
    await (await get('backup')).text();
    expect(backend.records.get('settings')).toEqual(before);
    expect((await readSettings(store)).sessionEpoch).toBe(4);
  });

  it('does not count a failed backup as made', async () => {
    const raw = backend.records.get('session0000000002000');
    if (!raw) throw new Error('setup');
    // A backup copies ciphertext as stored, so only a read failure can stop it.
    backend.scan = async function* () {
      yield await Promise.resolve(raw);
      throw new Error('connection lost');
    };
    const res = await get('backup');
    await expect(res.text()).rejects.toThrow();
    expect(await readLastBackupAt(store)).toBeNull();
  });
});
