import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { MemoryProblems, type ProblemLog } from './problems.js';

/** The same behaviour from the in-memory log and the MongoDB one. */
function problemsContract(name: string, make: () => ProblemLog) {
  describe(`problem log (${name})`, () => {
    it('returns problems since a time, newest first, up to a limit', async () => {
      const log = make();
      const at = (iso: string) => new Date(iso);
      await log.record({
        route: 'data',
        method: 'GET',
        error: 'Error',
        at: at('2026-11-10T00:00:00Z'),
      });
      await log.record({
        route: 'edit',
        method: 'POST',
        error: 'TypeError',
        at: at('2026-11-24T00:00:00Z'),
      });
      await log.record({
        route: 'auth',
        method: 'POST',
        error: 'MongoServerError',
        at: at('2026-11-25T00:00:00Z'),
      });
      const recent = await log.since(at('2026-11-19T00:00:00Z'), 10);
      expect(recent.map((p) => p.route)).toEqual(['auth', 'edit']);
      expect(recent[0]).toEqual({
        route: 'auth',
        method: 'POST',
        error: 'MongoServerError',
        at: at('2026-11-25T00:00:00Z'),
      });
      expect(await log.since(at('2026-11-01T00:00:00Z'), 1)).toHaveLength(1);
    });
  });
}

problemsContract('memory', () => new MemoryProblems());

const mongoUri = process.env['MONGODB_TEST_URI'];
if (!mongoUri && process.env['REQUIRE_MONGO_TESTS']) {
  throw new Error('REQUIRE_MONGO_TESTS is set but MONGODB_TEST_URI is not: refusing to skip.');
}
if (mongoUri) {
  const { closeDb, getDb } = await import('./mongoBackend.js');
  const { MongoProblems } = await import('./problems.js');
  const db = await getDb(mongoUri, `test_${randomBytes(4).toString('hex')}`);
  problemsContract('mongodb', () => new MongoProblems(db));
  afterAll(async () => {
    await db.dropDatabase();
    await closeDb();
  });
}
