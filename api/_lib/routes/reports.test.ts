/**
 * Reports end to end against the in-memory store: download the facts, upload a report written
 * from them, decide and answer on Review, and apply and undo a suggested change.
 */
import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { athlete, blocks, exercises, sessions } from '../../../src/lib/reportFixture.test-data.js';
import { blockSchema } from '../../../src/lib/schemas.js';
import { loadKeyring } from '../crypto.js';
import { MemoryBackend } from '../memoryBackend.js';
import { createSessionToken, SESSION_COOKIE } from '../session.js';
import { RecordStore } from '../store.js';
import { makeDataHandler } from './data.js';
import { makeDownloadHandler } from './download.js';
import { makeEditHandler } from './edit.js';

const ORIGIN = 'https://lifting.example.test';
const ring = loadKeyring({
  DATA_KEY_V1: randomBytes(32).toString('base64'),
  ID_HMAC_KEY: randomBytes(32).toString('base64'),
});
const secret = randomBytes(32);
const now = new Date('2026-11-26T17:00:00Z');

let store: RecordStore;
let cookie: string;
let edit: ReturnType<typeof makeEditHandler>;
let data: ReturnType<typeof makeDataHandler>;
let download: ReturnType<typeof makeDownloadHandler>;

beforeEach(async () => {
  store = new RecordStore(new MemoryBackend(), ring, () => now);
  const deps = {
    config: { sessionSecret: secret, allowedOrigins: [ORIGIN] },
    store,
    now: () => now,
  };
  edit = makeEditHandler(deps);
  data = makeDataHandler(deps);
  download = makeDownloadHandler(deps);
  cookie = `${SESSION_COOKIE}=${await createSessionToken(secret, 0, now)}`;
  await store.put('athlete', athlete);
  await store.putMany('exercise', exercises);
  await store.putMany('block', blocks);
  await store.putMany(
    'session',
    sessions.map((s) => ({ ...s, month: s.data.date.slice(0, 7) })),
  );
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

const facts = async (query: string, withCookie = true) =>
  download(
    new Request(`${ORIGIN}/api/download?action=facts&${query}`, {
      headers: withCookie ? { cookie } : {},
    }),
  );

const weeklyFacts = async () =>
  (await (await facts('kind=weekly&athleteId=a1&week=2026-11-16')).json()) as Record<
    string,
    unknown
  >;

const reports = async () => {
  const res = await data(
    new Request(`${ORIGIN}/api/data?action=reports&athleteId=a1`, { headers: { cookie } }),
  );
  return ((await res.json()) as { records: { id: string; data: Record<string, unknown> }[] })
    .records;
};

const report = (over: Record<string, unknown> = {}) => ({
  kind: 'weekly',
  title: 'Week of November 16',
  headline: 'Squat doubles at 315 lb moved well.',
  summary: 'Best estimate 395.9 lb from the top single.',
  sections: [{ heading: 'Squat', status: 'good', paragraphs: ['Doubles at 79.6% of e1RM.'] }],
  steps: [{ id: 'log-rpe', text: 'Log RPE on every top single.' }],
  askAbout: [{ setId: 's-w3.0.4', question: 'How did the single feel?' }],
  changes: [
    {
      op: 'edit',
      id: 'add-set',
      why: 'RPE stayed low, so one more double.',
      blockId: 'b1',
      prescriptionId: 'p41',
      sets: 4,
    },
  ],
  ...over,
});

const upload = async (r = report()) =>
  post('report', { athleteId: 'a1', upload: { report: r, facts: await weeklyFacts() } });

const blockNow = async () => (await store.get('block', 'b1', blockSchema))?.days;
const day41 = async () => (await blockNow())?.find((d) => d.week === 4 && d.day === 1);

describe('facts download', () => {
  it('needs the session, and names the file by kind, athlete and week', async () => {
    expect((await facts('kind=weekly&athleteId=a1&week=2026-11-16', false)).status).toBe(401);
    const res = await facts('kind=weekly&athleteId=a1&week=2026-11-18');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="report-data-weekly-raymond-2026-11-16.json"',
    );
    const body = (await res.json()) as { period: unknown; log: unknown[] };
    expect(body.period).toEqual({ from: '2026-11-16', to: '2026-11-22' });
    expect(body.log).toHaveLength(8);
  });

  it('refuses an unknown athlete, a future week and a bad query', async () => {
    expect((await facts('kind=weekly&athleteId=nobody&week=2026-11-16')).status).toBe(404);
    expect((await facts('kind=weekly&athleteId=a1&week=2026-12-07')).status).toBe(422);
    expect((await facts('kind=block&athleteId=a1')).status).toBe(422);
    expect((await facts('kind=block&athleteId=a1&blockId=b1')).status).toBe(200);
  });
});

describe('upload', () => {
  it('saves a checked report with its set quotes and change views', async () => {
    const res = await upload();
    expect(res).toMatchObject({ status: 200, body: { unverified: [] } });
    const [saved] = await reports();
    expect(saved?.data).toMatchObject({
      period: { from: '2026-11-16', to: '2026-11-22' },
      asked: { 's-w3.0.4': '2026-11-16 Squat: 365 lb × 1 @ RPE 8 (top)' },
      changeViews: {
        'add-set': {
          where: 'Mesocycle 3, week 4 day 1 (2026-11-23)',
          before: 'Squat 3 × 2 @ 320 lb · RPE 5–6',
          after: 'Squat 4 × 2 @ 320 lb · RPE 5–6',
        },
      },
    });
  });

  it('lists numbers it can’t find in the facts', async () => {
    const res = await upload(report({ headline: 'Squat is near 430 lb.' }));
    expect(res.body['unverified']).toEqual(['430']);
  });

  it('refuses unknown exercises and changes outside next week', async () => {
    const swap = {
      op: 'swap',
      id: 'swap',
      why: 'w',
      blockId: 'b1',
      prescriptionId: 'p41',
      exercise: 'Belt squat',
    };
    const bad = await upload(report({ changes: [swap] }));
    expect(bad.status).toBe(422);
    expect(bad.body['error']).toMatch(/“Belt squat” isn’t in the exercise library/);
    const early = { ...report().changes[0], prescriptionId: 'p31' };
    expect((await upload(report({ changes: [early] }))).body['error']).toMatch(
      /isn’t in next week/,
    );
  });
});

describe('review', () => {
  const idOf = async () => {
    await upload();
    const [r] = await reports();
    if (!r) throw new Error('no report');
    return r.id;
  };

  it('keeps decisions, reasons and answers, and an update for the same week keeps them', async () => {
    const reportId = await idOf();
    await post('review', {
      op: 'decide',
      reportId,
      stepId: 'log-rpe',
      decision: 'notnow',
      reason: 'Busy week.',
    });
    await post('review', {
      op: 'answer',
      reportId,
      setId: 's-w3.0.4',
      answer: 'Fast, about an 8.',
    });
    await upload(report({ headline: 'Updated.' }));
    const [r] = await reports();
    expect(r?.id).toBe(reportId);
    expect(r?.data).toMatchObject({
      decisions: { 'log-rpe': 'notnow' },
      reasons: { 'log-rpe': 'Busy week.' },
      answers: { 's-w3.0.4': 'Fast, about an 8.' },
    });
    expect(
      (await post('review', { op: 'answer', reportId, setId: 's-w2.0.0', answer: 'x' })).status,
    ).toBe(404);
  });

  it('applies a change to next week, refuses a second apply, and undoes it', async () => {
    const reportId = await idOf();
    const before = await day41();
    expect((await post('review', { op: 'apply', reportId, changeId: 'add-set' })).status).toBe(200);
    expect((await day41())?.items[0]?.sets).toBe(4);
    expect((await post('review', { op: 'apply', reportId, changeId: 'add-set' })).status).toBe(422);
    // An update that drops the applied change is refused until it's undone.
    const dropped = await upload(report({ changes: [] }));
    expect(dropped.body['error']).toMatch(/Undo it first/);
    expect((await post('review', { op: 'undo', reportId, changeId: 'add-set' })).status).toBe(200);
    expect(await day41()).toEqual(before);
  });

  it('takes an update that keeps an applied remove, though its prescription is gone', async () => {
    const remove = {
      op: 'remove',
      id: 'drop',
      why: 'Too much.',
      blockId: 'b1',
      prescriptionId: 'p42',
    };
    await upload(report({ changes: [remove] }));
    const [r] = await reports();
    expect((await post('review', { op: 'apply', reportId: r?.id, changeId: 'drop' })).status).toBe(
      200,
    );
    const again = await upload(report({ headline: 'Updated.', changes: [remove] }));
    expect(again.status).toBe(200);
    expect((await reports())[0]?.data).toMatchObject({
      applied: { drop: expect.anything() as unknown },
      changeViews: { drop: { after: 'Removed' } },
    });
  });

  it('adds a new block review, archives the older one, and gives the new facts its answers', async () => {
    const blockFacts = async () =>
      (await (await facts('kind=block&athleteId=a1&blockId=b1')).json()) as Record<string, unknown>;
    const blockReport = report({ kind: 'block', changes: [] });
    const first = await post('report', {
      athleteId: 'a1',
      upload: { report: blockReport, facts: await blockFacts() },
    });
    const firstId = first.body['id'];
    await post('review', { op: 'answer', reportId: firstId, setId: 's-w3.0.4', answer: 'Easy.' });

    // The next review's facts read the first one as the last report, answers included.
    const next = await blockFacts();
    expect(next['lastReport']).toMatchObject({
      askedAbout: [{ setId: 's-w3.0.4', answer: 'Easy.' }],
    });
    const second = await post('report', {
      athleteId: 'a1',
      upload: { report: { ...blockReport, headline: 'Second.' }, facts: next },
    });
    expect(second.status).toBe(200);
    expect(second.body['id']).not.toBe(firstId);

    const all = await reports();
    expect(all).toHaveLength(2);
    expect(all.find((r) => r.id === firstId)?.data).toMatchObject({
      answers: { 's-w3.0.4': 'Easy.' },
    });
    // The archived one is read-only; the new one takes decisions.
    const old = await post('review', {
      op: 'decide',
      reportId: firstId,
      stepId: 'log-rpe',
      decision: 'done',
    });
    expect(old.status).toBe(409);
    expect(old.body['error']).toMatch(/archived/);
    expect(
      (
        await post('review', {
          op: 'decide',
          reportId: second.body['id'],
          stepId: 'log-rpe',
          decision: 'done',
        })
      ).status,
    ).toBe(200);
  });

  it('gives weekly facts the block review written by that week\u2019s Sunday', async () => {
    const blockFacts = (await (await facts('kind=block&athleteId=a1&blockId=b1')).json()) as Record<
      string,
      unknown
    >;
    const review = await post('report', {
      athleteId: 'a1',
      upload: {
        report: report({ kind: 'block', title: 'Mid-block review', changes: [] }),
        facts: blockFacts,
      },
    });
    await post('review', {
      op: 'answer',
      reportId: review.body['id'],
      setId: 's-w3.0.4',
      answer: 'Easy.',
    });
    // Written on 11/26: in force for the week of 11/23, not for the week before.
    const thisWeek = (await (await facts('kind=weekly&athleteId=a1&week=2026-11-23')).json()) as {
      blockReview: unknown;
    };
    expect(thisWeek.blockReview).toMatchObject({
      title: 'Mid-block review',
      askedAbout: [{ setId: 's-w3.0.4', answer: 'Easy.' }],
    });
    expect((await weeklyFacts())['blockReview']).toBeNull();

    // A newer review of the block archives the first; weekly facts follow the newest.
    await post('report', {
      athleteId: 'a1',
      upload: {
        report: report({ kind: 'block', title: 'Second review', changes: [] }),
        facts: blockFacts,
      },
    });
    const after = (await (await facts('kind=weekly&athleteId=a1&week=2026-11-23')).json()) as {
      blockReview: unknown;
    };
    expect(after.blockReview).toMatchObject({ title: 'Second review' });
  });

  it('carries an applied change to the next block review, with Undo, and refuses it altered', async () => {
    const blockFacts = async () =>
      (await (await facts('kind=block&athleteId=a1&blockId=b1')).json()) as Record<string, unknown>;
    const more = {
      op: 'edit',
      id: 'more-sets',
      why: 'Doubles moved fast.',
      blockId: 'b2',
      prescriptionId: 'n11',
      sets: 5,
    };
    const blockReport = report({ kind: 'block', askAbout: [], changes: [more] });
    const first = await post('report', {
      athleteId: 'a1',
      upload: { report: blockReport, facts: await blockFacts() },
    });
    const firstId = first.body['id'];
    expect(
      (await post('review', { op: 'apply', reportId: firstId, changeId: 'more-sets' })).status,
    ).toBe(200);

    const altered = await post('report', {
      athleteId: 'a1',
      upload: {
        report: { ...blockReport, changes: [{ ...more, sets: 6 }] },
        facts: await blockFacts(),
      },
    });
    expect(altered.body['error']).toMatch(/Undo it first/);

    const second = await post('report', {
      athleteId: 'a1',
      upload: { report: blockReport, facts: await blockFacts() },
    });
    const secondId = second.body['id'];
    const newest = (await reports()).find((r) => r.id === secondId);
    expect(newest?.data).toMatchObject({ applied: { 'more-sets': expect.anything() as unknown } });
    // Applied once only: a second Apply is refused, and Undo works from the new review.
    expect(
      (await post('review', { op: 'apply', reportId: secondId, changeId: 'more-sets' })).status,
    ).toBe(422);
    expect(
      (await post('review', { op: 'undo', reportId: secondId, changeId: 'more-sets' })).status,
    ).toBe(200);
    const n11 = (await store.get('block', 'b2', blockSchema))?.days[0]?.items[0];
    expect(n11?.sets).toBe(3);
  });

  it('never changes a day that has a logged session', async () => {
    const reportId = await idOf();
    await store.put('session', {
      id: 's-w4',
      month: '2026-11',
      data: {
        athleteId: 'a1',
        date: '2026-11-23',
        type: 'normal',
        planned: { blockId: 'b1', week: 4, day: 1 },
        entries: [],
        createdAt: now.toISOString(),
      },
    });
    const res = await post('review', { op: 'apply', reportId, changeId: 'add-set' });
    expect(res.status).toBe(422);
    expect(res.body['error']).toMatch(/logged session/);
    expect((await day41())?.items[0]?.sets).toBe(3);
  });
});
