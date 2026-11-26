/**
 * A short record of unexpected server errors, so a failure isn't only in Vercel's logs (kept one
 * hour on Hobby). Each entry holds the route, the method and the error's class name: never a
 * message, a body or any training data. Entries expire after 30 days on their own.
 */
import type { Db } from 'mongodb';

export interface Problem {
  route: string;
  method: string;
  /** The error's class name (TypeError, MongoServerError), never its message. */
  error: string;
  at: Date;
}

export interface ProblemLog {
  record(p: Problem): Promise<void>;
  /** Problems since `since`, newest first, at most `limit`. */
  since(since: Date, limit: number): Promise<Problem[]>;
}

/** How long problems are kept. */
export const PROBLEM_DAYS = 30;

export class MemoryProblems implements ProblemLog {
  readonly items: Problem[] = [];

  record(p: Problem): Promise<void> {
    this.items.push(p);
    return Promise.resolve();
  }

  since(since: Date, limit: number): Promise<Problem[]> {
    return Promise.resolve(
      this.items
        .filter((p) => p.at >= since)
        .sort((a, b) => b.at.getTime() - a.at.getTime())
        .slice(0, limit),
    );
  }
}

interface ProblemDoc extends Problem {
  expiresAt: Date;
}

export class MongoProblems implements ProblemLog {
  private ready: Promise<unknown> | undefined;

  constructor(private readonly db: Db) {}

  private async col() {
    const col = this.db.collection<ProblemDoc>('problems');
    // MongoDB deletes each entry once its expiry passes.
    this.ready ??= col.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }, undefined);
    await this.ready;
    return col;
  }

  async record(p: Problem): Promise<void> {
    const expiresAt = new Date(p.at.getTime() + PROBLEM_DAYS * 24 * 60 * 60 * 1000);
    await (await this.col()).insertOne({ ...p, expiresAt });
  }

  async since(since: Date, limit: number): Promise<Problem[]> {
    const docs = await (
      await this.col()
    )
      .find({ at: { $gte: since } }, { projection: { _id: 0, expiresAt: 0 } })
      .sort({ at: -1 })
      .limit(limit)
      .toArray();
    return docs.map((d) => ({ route: d.route, method: d.method, error: d.error, at: d.at }));
  }
}
