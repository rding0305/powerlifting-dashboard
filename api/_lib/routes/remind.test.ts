import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  isPushServiceUrl,
  pushRecordSchema,
  type Block,
  type PushSubscriptionData,
} from '../../../src/lib/schemas.js';
import { loadKeyring } from '../crypto.js';
import { MemoryBackend } from '../memoryBackend.js';
import { createSessionToken, SESSION_COOKIE } from '../session.js';
import { pushId, type SendResult } from '../push.js';
import { RecordStore } from '../store.js';
import { makeEditHandler } from './edit.js';
import { makeRemindHandler } from './remind.js';

// 16:00 UTC on a Monday: 8 AM Pacific, the same date in New York.
const NOW = new Date('2026-11-30T16:00:00Z');
const ORIGIN = 'https://lifting.example.test';
const CRON = randomBytes(32).toString('base64');
const ring = loadKeyring({
  DATA_KEY_V1: randomBytes(32).toString('base64'),
  ID_HMAC_KEY: randomBytes(32).toString('base64'),
});
const secret = randomBytes(32);

const sub = (n: number): PushSubscriptionData => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${String(n)}`,
  keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
});

const plan = (athleteId: string): Block => ({
  athleteId,
  name: 'Mesocycle 1',
  type: 'strength',
  startDate: '2026-11-30',
  weeks: 1,
  daysPerWeek: 1,
  status: 'active',
  days: [
    {
      week: 1,
      day: 1,
      date: '2026-11-30',
      items: [
        {
          id: 'rx',
          exerciseId: 'sq',
          sets: 1,
          reps: { kind: 'fixed', n: 1 },
          load: { kind: 'weight', weight: { value: 150, unit: 'lb' } },
          tag: 'top',
        },
      ],
    },
  ],
});

let store: RecordStore;
let sent: { endpoint: string; payload: string }[];
let outcome: (endpoint: string) => SendResult;

beforeEach(async () => {
  store = new RecordStore(new MemoryBackend(), ring, () => NOW);
  sent = [];
  outcome = () => 'ok';
  const athlete = (name: string, reminders: boolean) => ({
    name,
    unit: 'lb' as const,
    timedRep: 'last' as const,
    archived: false,
    reminders,
  });
  await store.put('athlete', { id: 'k', data: athlete('Koby', true) });
  await store.put('athlete', { id: 'r', data: athlete('Raymond', false) });
  await store.put('exercise', {
    id: 'sq',
    data: {
      name: 'Squat',
      aliases: [],
      role: 'competition',
      lift: 'squat',
      primary: ['quads'],
      secondary: [],
      loadType: 'barbell',
      defaultUnit: 'lb',
    },
  });
  await store.put('block', { id: 'bk', data: plan('k') });
  await store.put('block', { id: 'br', data: plan('r') });
  const phone = (n: number, athleteId: string) =>
    store.put('push', {
      id: pushId(sub(n).endpoint),
      data: { athleteId, subscription: sub(n), createdAt: NOW.toISOString() },
    });
  await phone(1, 'k');
  await phone(2, 'k');
  await phone(3, 'r');
});

const remind = (auth: string | null, send = true) =>
  makeRemindHandler({
    cronSecret: CRON,
    store,
    now: () => NOW,
    send: send
      ? (s, payload) => {
          sent.push({ endpoint: s.endpoint, payload });
          return Promise.resolve(outcome(s.endpoint));
        }
      : null,
  })(
    new Request(`${ORIGIN}/api/remind`, {
      headers: auth === null ? {} : { authorization: auth },
    }),
  );

describe('GET /api/remind', () => {
  it('refuses anything but the cron, and says when push isn’t set up', async () => {
    expect((await remind(null)).status).toBe(401);
    expect((await remind(`Bearer ${CRON}x`)).status).toBe(401);
    expect((await remind(`Bearer ${CRON}`, false)).status).toBe(503);
    expect(sent).toEqual([]);
  });

  it('sends today’s day to every phone of each person with reminders on, and nobody else', async () => {
    const res = await remind(`Bearer ${CRON}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ people: 1, sent: 2, gone: 0, failed: 0 });
    expect(sent.map((s) => s.endpoint).sort()).toEqual([sub(1).endpoint, sub(2).endpoint]);
    expect(JSON.parse(sent[0]?.payload ?? '{}')).toEqual({
      title: 'Workout today: Mesocycle 1, week 1 day 1',
      body: 'Squat 1 × 1 @ 150 lb.',
      url: '/today',
    });
  });

  it('drops a phone the push service says is gone, and keeps one that only failed', async () => {
    outcome = (endpoint) => (endpoint === sub(1).endpoint ? 'gone' : 'failed');
    expect(await (await remind(`Bearer ${CRON}`)).json()).toEqual({
      people: 1,
      sent: 0,
      gone: 1,
      failed: 1,
    });
    const left = (await store.list('push', pushRecordSchema)).map((p) => p.id);
    expect(left).not.toContain(pushId(sub(1).endpoint));
    expect(left).toContain(pushId(sub(2).endpoint));
  });
});

describe('POST /api/edit/push-on and push-off', () => {
  const edit = async (action: string, body: unknown) => {
    const cookie = `${SESSION_COOKIE}=${await createSessionToken(secret, 0, NOW)}`;
    return makeEditHandler({
      config: { sessionSecret: secret, allowedOrigins: [ORIGIN] },
      store,
      now: () => NOW,
    })(
      new Request(`${ORIGIN}/api/edit?action=${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify(body),
      }),
    );
  };

  it('signs a phone up for one person (again replaces), refuses bad input, and signs it off', async () => {
    expect((await edit('push-on', { athleteId: 'k', subscription: sub(9) })).status).toBe(200);
    expect((await edit('push-on', { athleteId: 'r', subscription: sub(9) })).status).toBe(200);
    const id = pushId(sub(9).endpoint);
    const one = await store.get('push', id, pushRecordSchema);
    expect(one).toMatchObject({ athleteId: 'r' });
    expect((await edit('push-on', { athleteId: 'nobody', subscription: sub(9) })).status).toBe(422);
    expect(
      (
        await edit('push-on', {
          athleteId: 'k',
          subscription: { ...sub(9), endpoint: 'https://lifting.example.test/ping' },
        })
      ).status,
    ).toBe(422);
    expect((await edit('push-off', { endpoint: sub(9).endpoint })).status).toBe(200);
    expect(await store.get('push', id, pushRecordSchema)).toBeNull();
  });
});

describe('isPushServiceUrl', () => {
  it('accepts only the browsers’ push services, over https on the normal port', () => {
    expect(isPushServiceUrl('https://web.push.apple.com/QGx')).toBe(true);
    expect(isPushServiceUrl('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(isPushServiceUrl('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(isPushServiceUrl('http://fcm.googleapis.com/fcm/send/abc')).toBe(false);
    expect(isPushServiceUrl('https://fcm.googleapis.com:8443/x')).toBe(false);
    expect(isPushServiceUrl('https://fcm.googleapis.com.evil.example/x')).toBe(false);
    expect(isPushServiceUrl('https://localhost/x')).toBe(false);
  });
});
