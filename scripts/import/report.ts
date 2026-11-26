/** What happened to each piece of the sheets, for the review file. */
import { createHash } from 'node:crypto';

export type Status = 'parsed' | 'guessed' | 'unplaced' | 'note';

export interface RowReport {
  file: string;
  sheet: string;
  /** The cell the row starts at ("A13"). */
  cell: string;
  /** The row's original text, cells joined by " | ". */
  text: string;
  status: Status;
  /** What the importer made of it, in words. */
  result: string;
  /** Why it is a guess, or why it couldn't be placed. */
  reasons: string[];
}

/** Stable, opaque ids from a description of where something sits in the sheets. */
export function stableId(...parts: string[]): string {
  return createHash('sha256').update(parts.join('|')).digest('base64url').slice(0, 22);
}
