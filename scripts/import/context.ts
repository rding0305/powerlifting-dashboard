/** Shared state while importing: the exercises used so far and the review rows. */
import type { Unit } from '../../src/lib/commonSchemas.js';
import { IMPORT_ATHLETE } from '../../src/lib/importBundle.js';
import type { Exercise, LoggedSet, SetTag } from '../../src/lib/schemas.js';
import { findExercise } from './library.js';
import { stableId, type RowReport } from './report.js';

export { IMPORT_ATHLETE };

export class ImportContext {
  readonly exercises = new Map<string, { id: string; data: Exercise }>();
  readonly reports: RowReport[] = [];

  constructor(
    /** The last day that counts as done; later days are planned only. */
    readonly today: string,
    readonly athleteUnit: Unit,
  ) {}

  /** The exercise a sheet name means, adding it to the import; unknown names become accessories. */
  exercise(rawName: string): { id: string; data: Exercise; guess: string | null } {
    const entry = findExercise(rawName);
    const data: Exercise = entry
      ? { ...entry, aliases: entry.aliases ?? [] }
      : {
          name: rawName.trim().slice(0, 60),
          aliases: [],
          role: 'accessory',
          primary: [],
          secondary: [],
          loadType: 'machine',
          defaultUnit: this.athleteUnit,
        };
    const known = this.exercises.get(data.name);
    if (known) return { ...known, guess: entry ? null : `"${rawName}" isn't in the library yet.` };
    const id = stableId('exercise', data.name);
    this.exercises.set(data.name, { id, data });
    return {
      id,
      data,
      guess: entry
        ? null
        : `"${rawName}" isn't in the library; added as an accessory with no muscles set.`,
    };
  }

  report(r: RowReport): void {
    this.reports.push(r);
  }
}

/** A logged set with optional fields left out rather than undefined (exact optional types). */
export function loggedSet(s: {
  load: LoggedSet['load'];
  reps: number;
  tag: SetTag;
  made: boolean;
  rpe?: number | undefined;
  repTime?: number | undefined;
}): LoggedSet {
  return {
    load: s.load,
    reps: s.reps,
    tag: s.tag,
    made: s.made,
    ...(s.rpe === undefined ? {} : { rpe: s.rpe }),
    ...(s.repTime === undefined ? {} : { repTime: s.repTime }),
  };
}
