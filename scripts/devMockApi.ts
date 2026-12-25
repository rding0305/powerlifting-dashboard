/**
 * Dev-only API for looking at the screens without the cloud: `MOCK_API=1 npx vite`.
 * Runs the real route handlers against an in-memory store seeded with made-up lifters, so reads
 * and writes behave as in production. Never part of a build: vite.config.ts adds it only to the
 * dev server, and only with MOCK_API=1. Sign in with username "coach", password "local-dev-only".
 */
import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import bcrypt from 'bcryptjs';
import type { Plugin } from 'vite';
import { loadKeyring } from '../api/_lib/crypto.js';
import { MemoryBackend } from '../api/_lib/memoryBackend.js';
import { MemoryCounters } from '../api/_lib/rateLimit.js';
import { makeAuthHandler } from '../api/_lib/routes/auth.js';
import { makeDataHandler } from '../api/_lib/routes/data.js';
import { makeDownloadHandler } from '../api/_lib/routes/download.js';
import { makeEditHandler } from '../api/_lib/routes/edit.js';
import type { Handler } from '../api/_lib/http.js';
import { RecordStore } from '../api/_lib/store.js';
import { addDays, weekStart } from '../src/lib/days.js';
import { todayIn } from '../src/lib/dates.js';
import type { LoggedSet, Session } from '../src/lib/schemas.js';
import { roundLoad } from '../src/lib/singleLoad.js';
import { LIBRARY } from './import/library.js';
import { stableId } from './import/report.js';

const ORIGIN = 'http://localhost:5174';

async function seed(store: RecordStore, now: Date): Promise<void> {
  const today = todayIn(now);
  const people = [
    {
      id: 'mock-alex',
      name: 'Alex',
      unit: 'lb' as const,
      order: 0,
      squat: 300,
      bench: 215,
      dead: 400,
    },
    {
      id: 'mock-sam',
      name: 'Sam',
      unit: 'kg' as const,
      order: 1,
      squat: 140,
      bench: 85,
      dead: 180,
    },
    {
      id: 'mock-jordan',
      name: 'Jordan',
      unit: 'lb' as const,
      order: 2,
      squat: 245,
      bench: 165,
      dead: 315,
    },
  ];
  const ex = (name: string) => stableId('exercise', name);
  await store.putMany(
    'exercise',
    LIBRARY.map((e) => ({ id: ex(e.name), data: { ...e, aliases: e.aliases ?? [] } })),
  );
  for (const p of people) {
    await store.put('athlete', {
      id: p.id,
      data: { name: p.name, unit: p.unit, timedRep: 'last', archived: false, order: p.order },
    });
    const start = addDays(weekStart(today), -14);
    const w = (x: number) => ({ value: x, unit: p.unit });
    const step = p.unit === 'lb' ? 5 : 2.5;
    const days = [];
    for (let week = 1; week <= 4; week++) {
      const up = (week - 1) * step;
      days.push(
        {
          week,
          day: 1,
          date: addDays(start, (week - 1) * 7),
          items: [
            {
              id: stableId(p.id, String(week), 'sq-top'),
              exerciseId: ex('Squat'),
              sets: 1,
              reps: { kind: 'fixed' as const, n: 1 },
              load: { kind: 'weight' as const, weight: w(p.squat * 0.9 + up) },
              tag: 'top' as const,
            },
            {
              id: stableId(p.id, String(week), 'sq'),
              exerciseId: ex('Squat'),
              sets: 5,
              reps: { kind: 'fixed' as const, n: 2 },
              load: { kind: 'weight' as const, weight: w(p.squat * 0.76 + up) },
              tag: 'back-off' as const,
            },
            {
              id: stableId(p.id, String(week), 'ext'),
              exerciseId: ex('Leg Extension'),
              sets: 2,
              reps: { kind: 'range' as const, min: 8, max: 12 },
              load: { kind: 'open' as const },
              tag: 'working' as const,
            },
          ],
        },
        {
          week,
          day: 2,
          date: addDays(start, (week - 1) * 7 + 2),
          items: [
            // A last warm-up, a single, then back-offs at a share of it.
            {
              id: stableId(p.id, String(week), 'bp-lwu'),
              exerciseId: ex('Bench'),
              sets: 1,
              reps: { kind: 'fixed' as const, n: 1 },
              load: { kind: 'weight' as const, weight: w(roundLoad(p.bench * 0.88, 2.5)) },
              tag: 'last-warm-up' as const,
            },
            {
              id: stableId(p.id, String(week), 'bp-top'),
              exerciseId: ex('Bench'),
              sets: 1,
              reps: { kind: 'fixed' as const, n: 1 },
              load: { kind: 'open' as const },
              rpe: { min: 8, max: 8 },
              tag: 'top' as const,
            },
            {
              id: stableId(p.id, String(week), 'bp'),
              exerciseId: ex('Bench'),
              sets: 3,
              reps: { kind: 'fixed' as const, n: 4 },
              load: { kind: 'ofSingle' as const, percent: 85, roundTo: 5 as const },
              tag: 'back-off' as const,
            },
            {
              id: stableId(p.id, String(week), 'tri'),
              exerciseId: ex('Tricep Extension'),
              sets: 1,
              reps: { kind: 'amrap' as const },
              load: { kind: 'open' as const },
              tag: 'working' as const,
            },
          ],
        },
        {
          week,
          day: 3,
          date: addDays(start, (week - 1) * 7 + 4),
          items: [
            {
              id: stableId(p.id, String(week), 'dl'),
              exerciseId: ex('Deadlift'),
              sets: 5,
              reps: { kind: 'fixed' as const, n: 2 },
              load: { kind: 'weight' as const, weight: w(p.dead * 0.76 + up) },
              tag: 'working' as const,
            },
          ],
        },
      );
    }
    const blockId = `${p.id}-block`;
    const block = {
      athleteId: p.id,
      name: 'Mesocycle 5',
      type: 'strength' as const,
      startDate: start,
      weeks: 4,
      daysPerWeek: 3,
      status: 'active' as const,
      days,
    };
    await store.put('block', { id: blockId, data: block });
    // Logged sessions for past planned days, with rep times creeping up a little each week.
    const sessions: { id: string; data: Session; month: string }[] = [];
    for (const d of days) {
      if (d.date >= today) continue;
      sessions.push({
        id: stableId(p.id, d.date, 'session'),
        month: d.date.slice(0, 7),
        data: {
          athleteId: p.id,
          date: d.date,
          planned: { blockId, week: d.week, day: d.day },
          type: 'normal',
          createdAt: `${d.date}T23:00:00.000Z`,
          entries: d.items
            .filter((i) => i.load.kind === 'weight')
            .map((i) => ({
              exerciseId: i.exerciseId,
              prescriptionId: i.id,
              sets: Array.from({ length: i.sets }, (_, k): LoggedSet => ({
                load: i.load.kind === 'weight' ? i.load.weight : null,
                reps: i.reps.kind === 'fixed' ? i.reps.n : 8,
                tag: i.tag,
                made: true,
                rpe: i.tag === 'top' ? 8 : 4 + k * 0.5,
                repTime: Math.round((1 + d.week * 0.02 + k * 0.03) * 1000) / 1000,
              })),
            })),
        },
      });
    }
    await store.putMany('session', sessions);
    // Earlier bench singles with RPE and rep time, so Log has a history to suggest from.
    await store.putMany(
      'session',
      [1, 2, 3, 4, 5].map((k) => {
        const date = addDays(start, -7 * k);
        const single = (share: number, rpe: number, repTime: number, tag: LoggedSet['tag']) => ({
          load: w(roundLoad(p.bench * share, 2.5)),
          reps: 1,
          rpe,
          repTime: Math.round((repTime + (k % 3) * 0.02) * 100) / 100,
          tag,
          made: true,
        });
        const data: Session = {
          athleteId: p.id,
          date,
          type: 'normal',
          createdAt: `${date}T23:00:00.000Z`,
          entries: [
            {
              exerciseId: ex('Bench'),
              sets: [single(0.88, 7, 0.92, 'last-warm-up'), single(0.94, 8, 1.1, 'top')],
            },
          ],
        };
        return { id: stableId(p.id, date, 'bench-single'), month: date.slice(0, 7), data };
      }),
    );
    // Daily logs for the last 10 days.
    for (let i = 10; i >= 0; i--) {
      const date = addDays(today, -i);
      const at = `${date}T22:00:00.000Z`;
      await store.put('day', {
        id: `day_${p.id}_${date}`,
        month: date.slice(0, 7),
        data: {
          athleteId: p.id,
          date,
          bodyweight: {
            value: (p.unit === 'lb' ? 200 : 90) - i * 0.1 + (i % 3) * 0.3,
            unit: p.unit,
          },
          steps: 8000 + ((i * 1371) % 5000),
          sleepHours: 6.5 + (i % 4) * 0.5,
          firstEntered: { bodyweight: at, steps: at, sleepHours: at },
        },
      });
    }
    await store.put('target', {
      id: `${p.id}-targets`,
      data: {
        athleteId: p.id,
        effectiveFrom: addDays(today, -60),
        steps: { min: 10000 },
        sleepHours: { min: 7, max: 9 },
        inclineWalk: true,
      },
    });
  }
}

function toRequest(req: IncomingMessage, body: Buffer): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string') headers.set(k, v);
  }
  // The real edge sets this; the rate limiter keys on it.
  headers.set('x-real-ip', '127.0.0.1');
  return new Request(`${ORIGIN}${req.url ?? '/'}`, {
    method: req.method ?? 'GET',
    headers,
    ...(req.method === 'GET' || req.method === 'HEAD' ? {} : { body }),
  });
}

export function devMockApi(): Plugin {
  return {
    name: 'dev-mock-api',
    apply: 'serve',
    async configureServer(server) {
      const now = () => new Date();
      const ring = loadKeyring({
        DATA_KEY_V1: randomBytes(32).toString('base64'),
        ID_HMAC_KEY: randomBytes(32).toString('base64'),
      });
      const store = new RecordStore(new MemoryBackend(), ring, now);
      await seed(store, now());
      const sessionSecret = randomBytes(32);
      const config = { sessionSecret, allowedOrigins: [ORIGIN] };
      const routes: Record<string, Handler> = {
        auth: makeAuthHandler({
          config: {
            ...config,
            username: 'coach',
            passwordHash: await bcrypt.hash('local-dev-only', 4),
          },
          store,
          counters: new MemoryCounters(),
          ring,
          now,
        }),
        data: makeDataHandler({ config, store, now }),
        edit: makeEditHandler({ config, store, now }),
        download: makeDownloadHandler({ config, store, now }),
      };
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const match = /^\/api\/([a-z]+)(?:\/([a-z-]+))?/.exec(req.url ?? '');
        const handler = match ? routes[match[1] ?? ''] : undefined;
        if (!match || !handler) {
          next();
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const url = new URL(req.url ?? '/', ORIGIN);
          if (match[2]) url.searchParams.set('action', match[2]);
          req.url = `${url.pathname}${url.search}`;
          void handler(toRequest(req, Buffer.concat(chunks))).then(async (response) => {
            res.statusCode = response.status;
            response.headers.forEach((v, k) => {
              // Browsers refuse Secure cookies on plain http other than localhost; keep them.
              res.setHeader(k, v);
            });
            res.end(Buffer.from(await response.arrayBuffer()));
          });
        });
      });
    },
  };
}
