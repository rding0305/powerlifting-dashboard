import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildImport } from '../../../scripts/import/build.js';
import { makeXlsx, serialOf } from '../../../scripts/import/testXlsx.js';
import { athleteSchema, exerciseSchema, sessionSchema } from '../../../src/lib/schemas.js';
import { loadKeyring } from '../crypto.js';
import { MemoryBackend } from '../memoryBackend.js';
import { createSessionToken, SESSION_COOKIE } from '../session.js';
import { RecordStore } from '../store.js';
import { makeEditHandler } from './edit.js';

const NOW = new Date('2026-11-26T12:00:00Z');
const ORIGIN = 'https://lifting.example.test';
const ring = loadKeyring({
  DATA_KEY_V1: randomBytes(32).toString('base64'),
  ID_HMAC_KEY: randomBytes(32).toString('base64'),
});
const secret = randomBytes(32);

const workbook = makeXlsx({
  'Mesocycle 9': {
    A1: { date: serialOf('2026-11-16') },
    B2: 'Weight',
    C2: 'Sets',
    D2: 'Reps',
    E2: 'RPE or Velocity',
    A3: 'Low Bar Squat',
    B3: '250',
    C3: 3,
    D3: 4,
    E3: '1.1s, 1.1s, 1.2s',
    A4: 'Leg Extensions',
    B4: 200,
    C4: 2,
    D4: 8,
    G1: { date: serialOf('2026-12-07') },
    H2: 'Weight',
    G3: 'Squat',
    H3: '300',
    I3: 1,
    J3: 1,
  },
});

const bundle = () =>
  buildImport([{ name: 'log.xlsx', buffer: workbook }], {
    athleteName: 'Sample Lifter',
    unit: 'lb',
    today: '2026-11-26',
    createdAt: NOW.toISOString(),
  }).bundle;

let store: RecordStore;
let backend: MemoryBackend;
let cookie: string;
let handler: ReturnType<typeof makeEditHandler>;

beforeEach(async () => {
  backend = new MemoryBackend();
  store = new RecordStore(backend, ring, () => NOW);
  handler = makeEditHandler({
    config: { sessionSecret: secret, allowedOrigins: [ORIGIN] },
    store,
    now: () => NOW,
  });
  cookie = `${SESSION_COOKIE}=${await createSessionToken(secret, 0, NOW)}`;
});

const post = (body: unknown, opts: { origin?: string; cookie?: boolean } = {}) =>
  handler(
    new Request(`${ORIGIN}/api/edit?action=import`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: opts.origin ?? ORIGIN,
        ...(opts.cookie === false ? {} : { cookie }),
      },
      body: JSON.stringify(body),
    }),
  );

describe('POST /api/edit/import', () => {
  it('needs a session and a same-origin request', async () => {
    expect((await post(bundle(), { cookie: false })).status).toBe(401);
    expect((await post(bundle(), { origin: 'https://evil.example' })).status).toBe(403);
  });

  it('refuses a file that is not an import bundle', async () => {
    expect((await post({ format: 'powerlifting-export' })).status).toBe(422);
  });

  it('creates the athlete and exercises and writes the sessions, encrypted', async () => {
    const res = await post(bundle());
    expect(res.status).toBe(200);
    const result = (await res.json()) as Record<string, unknown>;
    expect(result).toMatchObject({
      athleteCreated: true,
      exercisesCreated: 2,
      blocks: 1,
      sessions: 1,
    });
    const [athlete] = await store.list('athlete', athleteSchema);
    expect(athlete?.data.name).toBe('Sample Lifter');
    const [session] = await store.list('session', sessionSchema, { months: ['2026-11'] });
    expect(session?.data.athleteId).toBe(athlete?.id);
    expect(session?.data.entries[0]?.sets).toHaveLength(3);
    for (const raw of backend.records.values()) {
      expect(Buffer.from(raw.ct).toString('utf8')).not.toContain('Sample Lifter');
    }
  });

  it('is safe to upload twice: same athlete, same records, nothing duplicated', async () => {
    await post(bundle());
    const before = backend.records.size;
    const second = (await (await post(bundle())).json()) as Record<string, unknown>;
    expect(second).toMatchObject({ athleteCreated: false, exercisesCreated: 0 });
    expect(backend.records.size).toBe(before);
  });

  it('matches exercises that already exist by name or alias, and uses their ids', async () => {
    await store.put('exercise', {
      id: 'existing-squat',
      data: exerciseSchema.parse({
        name: 'Comp Squat',
        aliases: ['LB Squat', 'Squat'],
        role: 'competition',
        lift: 'squat',
        loadType: 'barbell',
        defaultUnit: 'lb',
      }),
    });
    const result = (await (await post(bundle())).json()) as Record<string, unknown>;
    expect(result).toMatchObject({ exercisesCreated: 1, exercisesMatched: 1 });
    const [session] = await store.list('session', sessionSchema, { months: ['2026-11'] });
    expect(session?.data.entries[0]?.exerciseId).toBe('existing-squat');
  });
});
