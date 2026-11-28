/**
 * A session being logged. It starts from the plan (sets prefilled), is kept on the phone until
 * Save succeeds (a basement gym may have no signal), and becomes a Session when saved: only sets
 * marked done are logged.
 */
import type { Unit } from './commonSchemas.js';
import type { Exercise, Gear, LoggedSet, Prescription, Session, SetTag } from './schemas.js';
import type { PlannedRef } from './today.js';

export interface DraftSet {
  load: number | null;
  unit: Unit;
  reps: number | null;
  rpe: number | null;
  repTime: number | null;
  tag: SetTag;
  made: boolean;
  done: boolean;
}

export interface DraftEntry {
  key: string;
  exerciseId: string;
  prescriptionId?: string;
  /** The plan, shown above the sets ("3 × 4 @ 272.5 lb"). */
  planned?: Prescription;
  sets: DraftSet[];
  note: string;
}

export interface Draft {
  athleteId: string;
  date: string;
  planned?: { blockId: string; week: number; day: number };
  /** Set when editing a session that was already saved. */
  sessionId?: string;
  type: Session['type'];
  entries: DraftEntry[];
  notes: string;
  bodyweight: number | null;
  pain: { where: string; what: string } | null;
  cardioMinutes: number | null;
  /** Absent on drafts saved by older versions of the app. */
  gear?: Gear;
}

let counter = 0;
const key = () => `e${String(Date.now())}${String(counter++)}`;

/**
 * Planned sets, each in the unit the plan was written in (a kg machine stays in kg); only a
 * blank or percentage load falls back to the athlete's unit.
 */
function setsFor(p: Prescription, athleteUnit: Unit): DraftSet[] {
  const load = p.load.kind === 'weight' ? p.load.weight.value : null;
  const unit = p.load.kind === 'weight' ? p.load.weight.unit : athleteUnit;
  const repsOf = (i: number) =>
    p.reps.kind === 'fixed'
      ? p.reps.n
      : p.reps.kind === 'range'
        ? p.reps.min
        : p.reps.kind === 'perSet'
          ? (p.reps.each[i] ?? null)
          : null;
  return Array.from({ length: p.sets }, (_, i) => ({
    load,
    unit,
    reps: repsOf(i),
    rpe: null,
    repTime: null,
    tag: p.tag,
    made: true,
    done: false,
  }));
}

/**
 * A fresh draft for a planned day (or an empty unplanned one when `ref` is null). `gear` is
 * usually what the athlete wore last time.
 */
export function draftFromPlan(
  athleteId: string,
  date: string,
  ref: PlannedRef | null,
  unit: Unit,
  gear?: Gear,
): Draft {
  return {
    athleteId,
    date,
    ...(ref ? { planned: { blockId: ref.blockId, week: ref.day.week, day: ref.day.day } } : {}),
    type: ref?.block.type === 'max-test' ? 'max-test' : 'normal',
    entries: (ref?.day.items ?? []).map((p) => ({
      key: key(),
      exerciseId: p.exerciseId,
      prescriptionId: p.id,
      planned: p,
      sets: setsFor(p, unit),
      note: '',
    })),
    notes: '',
    bodyweight: null,
    pain: null,
    cardioMinutes: null,
    ...(gear && hasGear(gear) ? { gear } : {}),
  };
}

/**
 * A draft lined up with its planned day: each planned exercise in plan order, with what was
 * logged for it, or its planned sets (not done) when nothing was logged yet, so saving partway
 * and editing later keeps the rest of the day. An exercise added by hand that is on the plan,
 * and has no planned line logged, takes that line. Exercises not on the plan follow. Applying
 * it again changes nothing.
 */
export function withPlan(d: Draft, ref: PlannedRef | null, unit: Unit): Draft {
  if (!ref) return d;
  const onPlan = new Set(ref.day.items.map((p) => p.id));
  const rest = [...d.entries];
  const entries: DraftEntry[] = [];
  for (const p of ref.day.items) {
    let mine = rest.filter((e) => e.prescriptionId === p.id);
    if (mine.length === 0) {
      const byHand = rest.find(
        (e) =>
          e.exerciseId === p.exerciseId &&
          (e.prescriptionId === undefined || !onPlan.has(e.prescriptionId)),
      );
      if (byHand) mine = [byHand];
    }
    for (const e of mine) rest.splice(rest.indexOf(e), 1);
    entries.push(
      ...(mine.length > 0
        ? mine.map((e) => ({ ...e, prescriptionId: p.id, planned: p }))
        : [
            {
              key: key(),
              exerciseId: p.exerciseId,
              prescriptionId: p.id,
              planned: p,
              sets: setsFor(p, unit),
              note: '',
            },
          ]),
    );
  }
  return { ...d, entries: [...entries, ...rest] };
}

/** A draft to edit a saved session: every saved set counts as done. */
export function draftFromSession(id: string, s: Session, unit: Unit): Draft {
  return {
    athleteId: s.athleteId,
    date: s.date,
    sessionId: id,
    ...(s.planned ? { planned: s.planned } : {}),
    type: s.type,
    entries: s.entries.map((e) => ({
      key: key(),
      exerciseId: e.exerciseId,
      ...(e.prescriptionId ? { prescriptionId: e.prescriptionId } : {}),
      sets: e.sets.map((x) => ({
        load: x.load?.value ?? null,
        unit: x.load?.unit ?? unit,
        reps: x.reps,
        rpe: x.rpe ?? null,
        repTime: x.repTime ?? null,
        tag: x.tag,
        made: x.made,
        done: true,
      })),
      note: e.note ?? '',
    })),
    notes: s.notes ?? '',
    bodyweight: s.bodyweight?.value ?? null,
    pain: s.pain ?? null,
    cardioMinutes: s.cardioMinutes ?? null,
    ...(s.gear ? { gear: s.gear } : {}),
  };
}

const hasGear = (g: Gear) => g.sleeves !== undefined || g.belt !== undefined;

/** A new set copying the one above it (the usual next set), not yet done. */
export function nextSet(entry: DraftEntry, unit: Unit): DraftSet {
  const last = entry.sets[entry.sets.length - 1];
  return last
    ? { ...last, done: false, made: true, rpe: null, repTime: null }
    : {
        load: null,
        unit,
        reps: null,
        rpe: null,
        repTime: null,
        tag: 'working',
        made: true,
        done: false,
      };
}

export function newEntry(exercise: { id: string; data: Exercise }, unit: Unit): DraftEntry {
  const u = exercise.data.loadType === 'machine' ? exercise.data.defaultUnit : unit;
  return {
    key: key(),
    exerciseId: exercise.id,
    sets: [
      {
        load: null,
        unit: u,
        reps: null,
        rpe: null,
        repTime: null,
        tag: 'working',
        made: true,
        done: false,
      },
    ],
    note: '',
  };
}

/**
 * The session to save, or the reason it can't be saved yet. Only done sets are logged. A reason
 * names the exercise and set, so it can be found in a long session.
 */
export function toSession(
  d: Draft,
  unit: Unit,
  bodyweightLoad: (exerciseId: string) => boolean,
  nameOf: (exerciseId: string) => string | undefined = () => undefined,
): { ok: true; session: Omit<Session, 'createdAt'> } | { ok: false; reason: string } {
  const entries = [];
  for (const e of d.entries) {
    const sets: LoggedSet[] = [];
    const missing = (n: number, what: 'reps' | 'weight') => ({
      ok: false as const,
      reason: `${nameOf(e.exerciseId) ?? 'An exercise'}, set ${String(n)} has no ${what}. Tap Edit on it and type the ${what}.`,
    });
    for (const [i, s] of e.sets.entries()) {
      if (!s.done) continue;
      if (s.reps === null) return missing(i + 1, 'reps');
      if (s.load === null && !bodyweightLoad(e.exerciseId)) return missing(i + 1, 'weight');
      sets.push({
        load: s.load === null ? null : { value: s.load, unit: s.unit },
        reps: s.reps,
        tag: s.tag,
        made: s.made,
        ...(s.rpe === null ? {} : { rpe: s.rpe }),
        ...(s.repTime === null ? {} : { repTime: s.repTime }),
      });
    }
    if (sets.length === 0) continue;
    entries.push({
      exerciseId: e.exerciseId,
      ...(e.prescriptionId ? { prescriptionId: e.prescriptionId } : {}),
      sets,
      ...(e.note.trim() ? { note: e.note.trim() } : {}),
    });
  }
  if (entries.length === 0 && d.cardioMinutes === null) {
    return {
      ok: false,
      reason: 'Mark at least one set done (or add cardio minutes) before saving.',
    };
  }
  return {
    ok: true,
    session: {
      athleteId: d.athleteId,
      date: d.date,
      ...(d.planned ? { planned: d.planned } : {}),
      type: d.type,
      entries,
      ...(d.notes.trim() ? { notes: d.notes.trim() } : {}),
      ...(d.bodyweight === null ? {} : { bodyweight: { value: d.bodyweight, unit } }),
      ...(d.pain?.where.trim()
        ? { pain: { where: d.pain.where.trim(), what: d.pain.what.trim() } }
        : {}),
      ...(d.cardioMinutes === null ? {} : { cardioMinutes: d.cardioMinutes }),
      ...(d.gear && hasGear(d.gear) ? { gear: d.gear } : {}),
    },
  };
}

/** Where a draft is kept on this device. */
export function draftStorageKey(
  d: Pick<Draft, 'athleteId' | 'date' | 'planned' | 'sessionId'>,
): string {
  const what =
    d.sessionId ??
    (d.planned
      ? `${d.planned.blockId}-${String(d.planned.week)}-${String(d.planned.day)}`
      : 'unplanned');
  return `draft:${d.athleteId}:${d.date}:${what}`;
}
