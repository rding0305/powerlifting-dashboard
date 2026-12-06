import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadKeyring } from '../crypto.js';
import { dayId } from '../edits.js';
import { MemoryBackend } from '../memoryBackend.js';
import { createSessionToken, SESSION_COOKIE } from '../session.js';
import { RecordStore } from '../store.js';
import { MemoryProblems } from '../problems.js';
import { recordBackup } from '../settings.js';
import { makeDataHandler } from './data.js';
import { makeEditHandler } from './edit.js';

const ORIGIN = 'https://lifting.example.test';
const ring = loadKeyring({
  DATA_KEY_V1: randomBytes(32).toString('base64'),
  ID_HMAC_KEY: randomBytes(32).toString('base64'),
});
const secret = randomBytes(32);
let now = new Date('2026-11-26T17:00:00Z'); // noon in New York

let store: RecordStore;
let cookie: string;
let edit: ReturnType<typeof makeEditHandler>;
let data: ReturnType<typeof makeDataHandler>;
let EX = '';

beforeEach(async () => {
  now = new Date('2026-11-26T17:00:00Z');
  store = new RecordStore(new MemoryBackend(), ring, () => now);
  const deps = {
    config: { sessionSecret: secret, allowedOrigins: [ORIGIN] },
    store,
    now: () => now,
  };
  edit = makeEditHandler(deps);
  data = makeDataHandler(deps);
  cookie = `${SESSION_COOKIE}=${await createSessionToken(secret, 0, now)}`;
  EX = await exercise();
});

const post = async (action: string, body: unknown) => {
  const res = await edit(
    new Request(`${ORIGIN}/api/edit?action=${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const get = async (query: string, withCookie = true) => {
  const res = await data(
    new Request(`${ORIGIN}/api/data?${query}`, { headers: withCookie ? { cookie } : {} }),
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

const exercise = async () =>
  (
    await post('save', {
      kind: 'exercise',
      data: {
        name: 'Squat',
        role: 'competition',
        lift: 'squat',
        loadType: 'barbell',
        defaultUnit: 'lb',
      },
    })
  ).body['id'] as string;

const athlete = async (name = 'Koby') =>
  (await post('save', { kind: 'athlete', data: { name, unit: 'lb' } })).body['id'] as string;

const session = (athleteId: string, date: string) => ({
  athleteId,
  date,
  type: 'normal',
  entries: [
    {
      exerciseId: EX,
      sets: [{ load: { value: 200, unit: 'lb' }, reps: 2, tag: 'working', made: true }],
    },
  ],
});

describe('reads', () => {
  it('need a session', async () => {
    expect((await get('action=base', false)).status).toBe(401);
  });

  it('return the base records and sessions by month', async () => {
    const id = await athlete();
    await post('save', { kind: 'session', data: session(id, '2026-11-20') });
    await post('save', { kind: 'session', data: session(id, '2026-10-02') });
    const base = await get('action=base');
    expect((base.body['athletes'] as unknown[]).length).toBe(1);
    const nov = await get('action=sessions&from=2026-11&to=2026-11');
    expect((nov.body['records'] as unknown[]).length).toBe(1);
    const both = await get('action=sessions&from=2026-10&to=2026-11');
    expect((both.body['records'] as unknown[]).length).toBe(2);
  });

  it('report the last backup and recent server problems with the base records', async () => {
    expect((await get('action=base')).body['status']).toEqual({ lastBackupAt: null, problems: [] });
    const problems = new MemoryProblems();
    await problems.record({ route: 'edit', method: 'POST', error: 'TypeError', at: now });
    // Older than 7 days: not shown.
    await problems.record({
      route: 'data',
      method: 'GET',
      error: 'Error',
      at: new Date('2026-11-10T12:00:00Z'),
    });
    await recordBackup(store, new Date('2026-11-20T15:00:00Z'));
    const withProblems = makeDataHandler({
      config: { sessionSecret: secret },
      store,
      now: () => now,
      problems,
    });
    const res = await withProblems(
      new Request(`${ORIGIN}/api/data?action=base`, { headers: { cookie } }),
    );
    expect(((await res.json()) as Record<string, unknown>)['status']).toEqual({
      lastBackupAt: '2026-11-20T15:00:00.000Z',
      problems: [{ route: 'edit', method: 'POST', error: 'TypeError', at: now.toISOString() }],
    });
  });

  it('refuse a bad or too-long month range', async () => {
    expect((await get('action=sessions&from=2026-12&to=2026-11')).status).toBe(422);
    expect((await get('action=sessions&from=2000-01&to=2026-11')).status).toBe(422);
    expect((await get('action=days&from=nope&to=2026-11')).status).toBe(422);
  });
});

describe('save and delete', () => {
  it('creates, then replaces by id, validating every record', async () => {
    const id = await athlete();
    expect(
      (await post('save', { kind: 'athlete', id, data: { name: 'Koby R', unit: 'kg' } })).status,
    ).toBe(200);
    expect((await post('save', { kind: 'athlete', data: { name: '' } })).status).toBe(422);
    expect(
      (await post('save', { kind: 'athlete', id: 'missing', data: { name: 'x', unit: 'lb' } }))
        .status,
    ).toBe(404);
  });

  it('refuses a save whose expected version is stale, so a change made elsewhere is kept', async () => {
    const id = await athlete();
    const loaded = { name: 'Koby', unit: 'lb', timedRep: 'last', archived: false };
    // Someone else renames the athlete after this phone loaded it.
    await post('save', { kind: 'athlete', id, data: { name: 'Ray', unit: 'lb' } });
    const stale = await post('save', {
      kind: 'athlete',
      id,
      expected: loaded,
      data: { name: 'Raymond D', unit: 'lb' },
    });
    expect(stale.status).toBe(409);
    expect(stale.body['error']).toMatch(/changed/);
    // With the current version as expected (keys in any order), the save goes through.
    const fresh = await post('save', {
      kind: 'athlete',
      id,
      expected: { unit: 'lb', name: 'Ray', timedRep: 'last', archived: false },
      data: { name: 'Raymond D', unit: 'lb' },
    });
    expect(fresh.status).toBe(200);
  });

  it('refuses a session that points at an exercise that does not exist', async () => {
    const id = await athlete();
    const bad = session(id, '2026-11-20');
    const entry = bad.entries[0];
    if (!entry) throw new Error('setup');
    entry.exerciseId = 'gone';
    expect((await post('save', { kind: 'session', data: bad })).status).toBe(422);
  });

  it('refuses records for an athlete that does not exist', async () => {
    const r = await post('save', { kind: 'session', data: session('nobody', '2026-11-20') });
    expect(r.status).toBe(422);
  });

  it('sets a session createdAt on the server and keeps it on later edits', async () => {
    const id = await athlete();
    const created = await post('save', {
      kind: 'session',
      data: { ...session(id, '2026-11-20'), createdAt: '2026-11-20T12:00:00Z' }, // ignored
    });
    const sessionId = created.body['id'] as string;
    now = new Date('2026-12-10T17:00:00Z');
    await post('save', { kind: 'session', id: sessionId, data: session(id, '2026-11-20') });
    const records = (await get('action=sessions&from=2026-11&to=2026-11')).body['records'] as {
      data: { createdAt: string };
    }[];
    expect(records[0]?.data.createdAt).toBe('2026-11-26T17:00:00.000Z');
  });

  it('parks an idea with a server createdAt, keeps it when decided, and lists it in base', async () => {
    const id = await athlete();
    const created = await post('save', {
      kind: 'idea',
      data: { athleteId: id, text: 'Conventional as the main deadlift', status: 'parked' },
    });
    expect(created.status).toBe(200);
    const ideaId = created.body['id'] as string;
    now = new Date('2026-12-10T17:00:00Z');
    expect(
      (
        await post('save', {
          kind: 'idea',
          id: ideaId,
          data: {
            athleteId: id,
            text: 'Conventional as the main deadlift',
            status: 'tried',
            decidedOn: '2026-12-10',
          },
        })
      ).status,
    ).toBe(200);
    const ideas = (await get('action=base')).body['ideas'] as {
      data: { status: string; createdAt: string };
    }[];
    expect(ideas[0]?.data).toMatchObject({
      status: 'tried',
      createdAt: '2026-11-26T17:00:00.000Z',
    });
    expect(
      (await post('save', { kind: 'idea', data: { athleteId: id, text: 'x', status: 'maybe' } }))
        .status,
    ).toBe(422);
    expect((await post('delete', { kind: 'idea', id: ideaId })).status).toBe(200);
  });

  it('never deletes athletes or exercises', async () => {
    expect((await post('delete', { kind: 'athlete', id: 'x' })).status).toBe(422);
    expect((await post('delete', { kind: 'exercise', id: 'x' })).status).toBe(422);
  });

  it('deletes a session', async () => {
    const id = await athlete();
    const sessionId = (await post('save', { kind: 'session', data: session(id, '2026-11-20') }))
      .body['id'];
    expect((await post('delete', { kind: 'session', id: sessionId })).status).toBe(200);
    expect(
      ((await get('action=sessions&from=2026-11&to=2026-11')).body['records'] as unknown[]).length,
    ).toBe(0);
  });
});

describe('merge exercises', () => {
  const accessory = async (name: string, aliases: string[] = []) =>
    (
      await post('save', {
        kind: 'exercise',
        data: { name, aliases, role: 'accessory', loadType: 'machine', defaultUnit: 'lb' },
      })
    ).body['id'] as string;
  const block = (athleteId: string, exerciseId: string) => ({
    athleteId,
    name: 'Mesocycle 4',
    type: 'strength',
    startDate: '2026-11-30',
    weeks: 1,
    daysPerWeek: 1,
    status: 'active',
    days: [
      {
        week: 1,
        day: 1,
        items: [
          {
            id: 'rx1',
            exerciseId,
            sets: 2,
            reps: { kind: 'fixed', n: 12 },
            load: { kind: 'open' },
            tag: 'working',
          },
        ],
      },
    ],
  });
  const withEntry = (athleteId: string, date: string, exerciseId: string) => ({
    ...session(athleteId, date),
    entries: [
      {
        exerciseId,
        sets: [{ load: { value: 42.5, unit: 'lb' }, reps: 13, tag: 'working', made: true }],
      },
    ],
  });

  it('moves every session and plan line to the kept exercise, keeps the old names, removes it', async () => {
    const a = await athlete();
    const from = await accessory('One Arm Tricep Extension', ['OA Extension']);
    const into = await accessory('One Arm Tricep Pushdown');
    const s1 = (await post('save', { kind: 'session', data: withEntry(a, '2026-10-02', from) }))
      .body['id'];
    await post('save', { kind: 'session', data: withEntry(a, '2026-11-20', into) });
    const untouched = (await post('save', { kind: 'session', data: session(a, '2026-11-21') }))
      .body['id'];
    const b = await post('save', { kind: 'block', data: block(a, from) });
    expect(b.status).toBe(200);

    const merged = await post('merge-exercise', { from, into });
    expect(merged).toEqual({ status: 200, body: { sessions: 1, blocks: 1 } });

    const sessions = (await get('action=sessions&from=2026-10&to=2026-11')).body['records'] as {
      id: string;
      data: { entries: { exerciseId: string }[] };
    }[];
    expect(sessions.find((r) => r.id === s1)?.data.entries[0]?.exerciseId).toBe(into);
    expect(sessions.find((r) => r.id === untouched)?.data.entries[0]?.exerciseId).toBe(EX);
    const base = (await get('action=base')).body as {
      exercises: { id: string; data: { aliases: string[] } }[];
      blocks: { data: { days: { items: { exerciseId: string }[] }[] } }[];
    };
    expect(base.exercises.map((e) => e.id)).not.toContain(from);
    expect(base.exercises.find((e) => e.id === into)?.data.aliases).toEqual([
      'One Arm Tricep Extension',
      'OA Extension',
    ]);
    expect(base.blocks[0]?.data.days[0]?.items[0]?.exerciseId).toBe(into);
  });

  it('refuses merging an exercise into itself or into one that does not exist', async () => {
    const from = await accessory('Cable Curl');
    expect((await post('merge-exercise', { from, into: from })).status).toBe(422);
    expect((await post('merge-exercise', { from, into: 'nope' })).status).toBe(404);
    expect((await post('merge-exercise', { from: 'nope', into: from })).status).toBe(404);
  });
});

describe('daily log', () => {
  it('merges fields and records when each was first entered, on the server clock', async () => {
    const id = await athlete();
    await post('day', {
      athleteId: id,
      date: '2026-11-25',
      values: { bodyweight: { value: 200, unit: 'lb' } },
    });
    now = new Date('2026-11-27T17:00:00Z');
    const r = await post('day', {
      athleteId: id,
      date: '2026-11-25',
      values: { steps: 12000, bodyweight: { value: 199, unit: 'lb' } },
    });
    expect(r.body['day']).toMatchObject({
      bodyweight: { value: 199, unit: 'lb' },
      steps: 12000,
      firstEntered: {
        bodyweight: '2026-11-26T17:00:00.000Z', // the edit kept the first time
        steps: '2026-11-27T17:00:00.000Z',
      },
    });
  });

  it('clearing a value keeps its first-entered time, so re-entering cannot restart the window', async () => {
    const id = await athlete();
    await post('day', { athleteId: id, date: '2026-11-20', values: { steps: 5000 } });
    now = new Date('2026-11-30T17:00:00Z');
    await post('day', { athleteId: id, date: '2026-11-20', values: { steps: null } });
    const r = await post('day', { athleteId: id, date: '2026-11-20', values: { steps: 12000 } });
    expect((r.body['day'] as { firstEntered: Record<string, string> }).firstEntered['steps']).toBe(
      '2026-11-26T17:00:00.000Z',
    );
  });

  it('refuses future days and unknown athletes, and stores one record per person per day', async () => {
    const id = await athlete();
    expect(
      (await post('day', { athleteId: id, date: '2026-11-27', values: { steps: 1 } })).status,
    ).toBe(422);
    expect(
      (await post('day', { athleteId: 'nobody', date: '2026-11-25', values: { steps: 1 } })).status,
    ).toBe(422);
    await post('day', { athleteId: id, date: '2026-11-25', values: { steps: 1 } });
    const days = (await get('action=days&from=2026-11&to=2026-11')).body['records'] as {
      id: string;
    }[];
    expect(days.map((d) => d.id)).toEqual([dayId(id, '2026-11-25')]);
  });
});
