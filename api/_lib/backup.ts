/**
 * Encrypted backups: every record exactly as stored (still encrypted), one JSON object per line.
 *
 *   {"type":"header","format":"powerlifting-backup","version":1,"createdAt":"…"}
 *   {"type":"record","_id":"…","kind":"session","k":1,"iv":"…","ct":"…","tag":"…","month":"…",…}
 *   …
 *   {"type":"manifest","records":412,"counts":{"athlete":3,…},"sha256":"…"}
 *
 * The manifest's SHA-256 covers every byte before it, so a truncated or edited file is refused.
 * A backup is useless without DATA_KEY_V1 (and any later DATA_KEY_Vn) to decrypt it. Record ids are
 * random, so ID_HMAC_KEY (used only for rate-limit keys, which aren't backed up) needn't match.
 *
 * Writing streams (the route never holds the whole database); reading is for the restore script,
 * which runs locally and can hold a file in memory.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { monthSchema } from '../../src/lib/commonSchemas.js';
import { DecryptError, openRecord, type Keyring } from './crypto.js';
import { KIND_SCHEMAS } from './kinds.js';
import { KINDS, type Kind, type RawRecord, type RecordBackend, type RecordStore } from './store.js';

export const BACKUP_FORMAT = 'powerlifting-backup';
export const BACKUP_VERSION = 1;

/** A problem with a backup file or a restore, in words the person running the script can act on. */
export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupError';
  }
}

const headerSchema = z.strictObject({
  type: z.literal('header'),
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  createdAt: z.iso.datetime(),
});

const recordLineSchema = z.strictObject({
  type: z.literal('record'),
  _id: z.string().min(1).max(200),
  kind: z.enum(KINDS),
  k: z.number().int().positive(),
  iv: z.base64().max(64),
  ct: z.base64().max(16 * 1024 * 1024),
  tag: z.base64().max(64),
  month: monthSchema.optional(),
  updatedAt: z.iso.datetime(),
});

const count = z.number().int().nonnegative();
const manifestSchema = z.strictObject({
  type: z.literal('manifest'),
  records: count,
  // A kind added after a backup was made is simply absent from its counts (read as 0).
  counts: z.strictObject(
    Object.fromEntries(KINDS.map((k) => [k, count.default(0)])) as Record<
      Kind,
      z.ZodDefault<typeof count>
    >,
  ),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

export type Counts = Record<Kind, number>;

/** The order kinds are written in: the small reference kinds first, logged sessions last. */
export const BACKUP_ORDER = KINDS;
export type BackupManifest = z.infer<typeof manifestSchema>;

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

function zeroCounts(): Counts {
  return Object.fromEntries(KINDS.map((k) => [k, 0])) as Counts;
}

/**
 * The backup file, line by line (each ends in "\n"), streamed from the store. Ends with the
 * manifest; a stream that stops early has none, and the restore refuses it.
 */
export async function* backupLines(store: RecordStore, now: Date): AsyncGenerator<string> {
  const hash = createHash('sha256');
  const counts = zeroCounts();
  const line = (value: unknown) => {
    const text = `${JSON.stringify(value)}\n`;
    hash.update(text, 'utf8');
    return text;
  };

  yield line({
    type: 'header',
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now.toISOString(),
  });
  for (const kind of BACKUP_ORDER) {
    for await (const r of store.scanRaw(kind)) {
      counts[kind]++;
      yield line({
        type: 'record',
        _id: r._id,
        kind: r.kind,
        k: r.k,
        iv: b64(r.iv),
        ct: b64(r.ct),
        tag: b64(r.tag),
        ...(r.month === undefined ? {} : { month: r.month }),
        updatedAt: r.updatedAt.toISOString(),
      });
    }
  }
  const manifest: BackupManifest = {
    type: 'manifest',
    records: Object.values(counts).reduce((s, n) => s + n, 0),
    counts,
    sha256: hash.digest('hex'),
  };
  yield `${JSON.stringify(manifest)}\n`;
}

export interface ParsedBackup {
  createdAt: string;
  manifest: BackupManifest;
  records: RawRecord[];
}

function parseLine<T>(schema: z.ZodType<T>, text: string, what: string): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new BackupError(`${what} is not valid JSON.`);
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BackupError(`${what} is not in the expected format.`);
  return parsed.data;
}

/**
 * Check a backup file's structure, checksum and counts, and decode its records. Doesn't decrypt:
 * see verifyRecords.
 */
export function parseBackup(text: string): ParsedBackup {
  if (!text.startsWith('{"type":"header"')) {
    throw new BackupError(
      "This isn't a backup from this app (an export can't be restored; use the encrypted backup).",
    );
  }
  if (!text.endsWith('\n')) {
    throw new BackupError('The backup is incomplete: it ends part-way. Download it again.');
  }
  const body = text.slice(0, -1);
  const manifestStart = body.lastIndexOf('\n') + 1;
  if (manifestStart === 0) {
    throw new BackupError('The backup is incomplete: the manifest is missing. Download it again.');
  }

  const header = parseLine(headerSchema, body.slice(0, body.indexOf('\n')), 'The first line');
  const manifestText = body.slice(manifestStart);
  if (!manifestText.startsWith('{"type":"manifest"')) {
    throw new BackupError('The backup is incomplete: the manifest is missing. Download it again.');
  }
  const manifest = parseLine(manifestSchema, manifestText, 'The manifest');
  const actual = createHash('sha256').update(text.slice(0, manifestStart), 'utf8').digest('hex');
  if (actual !== manifest.sha256) {
    throw new BackupError(
      "The backup's checksum doesn't match: the file was changed or damaged after it was made.",
    );
  }

  const lines = body
    .slice(0, manifestStart - 1)
    .split('\n')
    .slice(1);
  const counts = zeroCounts();
  const seen = new Set<string>();
  const records = lines.map((text, i): RawRecord => {
    const r = parseLine(recordLineSchema, text, `Record ${String(i + 1)}`);
    if (seen.has(r._id)) throw new BackupError(`Record ${String(i + 1)} repeats an earlier id.`);
    seen.add(r._id);
    counts[r.kind]++;
    return {
      _id: r._id,
      kind: r.kind,
      k: r.k,
      iv: new Uint8Array(Buffer.from(r.iv, 'base64')),
      ct: new Uint8Array(Buffer.from(r.ct, 'base64')),
      tag: new Uint8Array(Buffer.from(r.tag, 'base64')),
      ...(r.month === undefined ? {} : { month: r.month }),
      updatedAt: new Date(r.updatedAt),
    };
  });

  if (records.length !== manifest.records || KINDS.some((k) => counts[k] !== manifest.counts[k])) {
    throw new BackupError("The backup's record counts don't match its manifest.");
  }
  return { createdAt: header.createdAt, manifest, records };
}

/** Decrypt every record and check it against its kind's schema. */
export function verifyRecords(records: readonly RawRecord[], ring: Keyring): Counts {
  const counts = zeroCounts();
  records.forEach((raw, i) => {
    const where = `Record ${String(i + 1)} of ${String(records.length)} (${raw.kind})`;
    if (!ring.dataKeys.has(raw.k)) {
      throw new BackupError(`${where} needs DATA_KEY_V${String(raw.k)}, which wasn't provided.`);
    }
    let value: unknown;
    try {
      value = openRecord(ring, raw._id, raw.kind, raw);
    } catch (error) {
      if (error instanceof DecryptError) {
        throw new BackupError(
          `${where} didn't decrypt. Check DATA_KEY_V${String(raw.k)} against your password manager.`,
        );
      }
      throw error;
    }
    const parsed = KIND_SCHEMAS[raw.kind].safeParse(value);
    if (!parsed.success) throw new BackupError(`${where} decrypted but isn't a valid record.`);
    counts[raw.kind]++;
  });
  return counts;
}

const RESTORE_BATCH = 500;

/** True when the database holds no record of any kind. */
export async function isEmpty(backend: RecordBackend): Promise<boolean> {
  for (const kind of KINDS) {
    const records = backend.scan(kind)[Symbol.asyncIterator]();
    const first = await records.next();
    await records.return?.();
    if (!first.done) return false;
  }
  return true;
}

/**
 * Load verified records into an empty database, then read everything back and decrypt it again.
 * Refuses a database that already has any record, so a restore never merges or overwrites.
 */
export async function restoreRecords(
  backend: RecordBackend,
  records: readonly RawRecord[],
  ring: Keyring,
): Promise<Counts> {
  if (!(await isEmpty(backend))) {
    throw new BackupError('That database already has data. Restore only into an empty database.');
  }
  for (let i = 0; i < records.length; i += RESTORE_BATCH) {
    await backend.putMany(records.slice(i, i + RESTORE_BATCH));
  }
  const readBack: RawRecord[] = [];
  for (const kind of KINDS) for await (const r of backend.scan(kind)) readBack.push(r);
  if (readBack.length !== records.length) {
    throw new BackupError(
      `Only ${String(readBack.length)} of ${String(records.length)} records were written.`,
    );
  }
  return verifyRecords(readBack, ring);
}
