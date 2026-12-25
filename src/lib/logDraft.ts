/**
 * A session being logged. It starts from the plan (sets prefilled), saves to the server as sets
 * are done, and is also kept on the phone (a basement gym may have no signal) until it's
 * finished. Only sets marked done are logged.
 */
import type { Unit, Weight } from './commonSchemas.js';
import type {
  Exercise,
  Gear,
  Groove,
  LoggedSet,
  Prescription,
  Session,
  SetTag,
} from './schemas.js';
import { backOffWeight, lastSingle, singleTag, type EarlierSingle } from './singleLoad.js';
import { plannedWeightAt, type PlannedRef } from './today.js';

export interface DraftSet {
  load: number | null;
  unit: Unit;
  reps: number | null;
  rpe: number | null;
  repTime: number | null;
  tag: SetTag;
  made: boolean;
  done: boolean;
  /** The weight filled in from today's single, so a weight the athlete typed is told apart. */
  fromSingle?: Weight;
}

export interface DraftEntry {
  key: string;
  exerciseId: string;
  prescriptionId?: string;
  /** The plan line this entry was done instead of (a swap); never set with `prescriptionId`. */
  replaces?: string;
  /** The plan, shown above the sets ("3 × 4 @ 272.5 lb"); for a swap, the line it replaced. */
  planned?: Prescription;
  sets: DraftSet[];
  note: string;
  /** How grooved the lift felt; absent until rated. */
  groove?: Groove;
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
  /** Plan lines removed on purpose, so the plan doesn't bring them back; absent when none. */
  removed?: string[];
  /**
   * True when the phone has changes the server doesn't have yet, false once they're saved.
   * Absent on a draft no one has changed, and on drafts kept by older versions of the app.
   */
  unsaved?: boolean;
}

let counter = 0;
const key = () => `e${String(Date.now())}${String(counter++)}`;

/** The weight a "steps from last time" line counts from, for an exercise; null if none yet. */
export type StepBase = (exerciseId: string) => Weight | null;

/**
 * Planned sets, each in the unit the plan was written in (a kg machine stays in kg); only a
 * blank or percentage load falls back to the athlete's unit. A line planned as steps from last
 * time takes last time's unit, and its weight too when the plan is no step (the same weight);
 * a step up or down is left blank, for the weight the stack shows.
 */
function setsFor(p: Prescription, athleteUnit: Unit, stepBase?: StepBase): DraftSet[] {
  const base = p.load.kind === 'step' ? (stepBase?.(p.exerciseId) ?? null) : null;
  const loadOf = (i: number) =>
    p.load.kind === 'step'
      ? p.load.steps === 0
        ? (base?.value ?? null)
        : null
      : (plannedWeightAt(p.load, i)?.value ?? null);
  const unit =
    p.load.kind === 'weight'
      ? p.load.weight.unit
      : p.load.kind === 'perSet'
        ? p.load.unit
        : (base?.unit ?? athleteUnit);
  const repsOf = (i: number) =>
    p.reps.kind === 'fixed'
      ? p.reps.n
      : p.reps.kind === 'range'
        ? p.reps.min
        : p.reps.kind === 'perSet'
          ? (p.reps.each[i] ?? null)
          : null;
  return Array.from({ length: p.sets }, (_, i) => ({
    load: loadOf(i),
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
 * usually what the athlete wore last time; `stepBase` gives the weight a "steps from last time"
 * line counts from.
 */
export function draftFromPlan(
  athleteId: string,
  date: string,
  ref: PlannedRef | null,
  unit: Unit,
  gear?: Gear,
  stepBase?: StepBase,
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
      sets: setsFor(p, unit, stepBase),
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
 * A draft lined up with its planned day: every planned exercise shows, with what was logged for
 * it, or its planned sets (not done) when nothing was logged yet, so saving partway and editing
 * later keeps the rest of the day. An exercise added by hand that is on the plan, and has no
 * planned line logged, takes that line. The draft keeps its own order (the order things were
 * done or moved to); a planned exercise not in it yet goes right after the one before it in the
 * plan. A plan changed since the draft began is followed where nothing is done yet: an exercise
 * with no set done takes its line's new sets, and one whose line is gone (nothing done, no note)
 * drops off. Applying it again changes nothing.
 */
export function withPlan(d: Draft, ref: PlannedRef | null, unit: Unit, stepBase?: StepBase): Draft {
  if (!ref) return d;
  const onPlan = new Set(ref.day.items.map((p) => p.id));
  const removed = new Set(d.removed);
  // Plan lines something on the screen is logged for: a removal mark on them no longer applies.
  const claimed = new Set<string>();
  const rest = [...d.entries];
  // Each draft entry linked to its plan line, and which line (by plan position) it belongs to.
  const linked = new Map<DraftEntry, DraftEntry>();
  const lineOf = new Map<DraftEntry, number>();
  const missing: { at: number; entry: DraftEntry }[] = [];
  ref.day.items.forEach((p, at) => {
    // A swap whose plan line was since changed to the same exercise now just follows the plan.
    let mine = rest.filter(
      (e) => e.prescriptionId === p.id || (e.replaces === p.id && e.exerciseId === p.exerciseId),
    );
    const swaps = rest.filter((e) => e.replaces === p.id && e.exerciseId !== p.exerciseId);
    if (mine.length === 0 && swaps.length === 0) {
      const byHand = rest.find(
        (e) =>
          e.exerciseId === p.exerciseId &&
          (e.prescriptionId === undefined || !onPlan.has(e.prescriptionId)),
      );
      if (byHand) mine = [byHand];
    }
    for (const e of [...mine, ...swaps]) rest.splice(rest.indexOf(e), 1);
    const [only] = mine;
    // The line's sets changed since this entry was set up, and none of its sets is done.
    const replanned =
      mine.length === 1 &&
      only?.planned !== undefined &&
      only.sets.every((x) => !x.done) &&
      JSON.stringify(setsFor(only.planned, unit, stepBase)) !==
        JSON.stringify(setsFor(p, unit, stepBase));
    for (const e of mine) {
      linked.set(e, {
        ...unlinked(e),
        prescriptionId: p.id,
        planned: p,
        ...(replanned ? { sets: setsFor(p, unit, stepBase) } : {}),
      });
    }
    for (const e of swaps) linked.set(e, { ...e, planned: p });
    for (const e of [...mine, ...swaps]) lineOf.set(e, at);
    if (mine.length > 0 || swaps.length > 0) claimed.add(p.id);
    else if (!removed.has(p.id)) {
      missing.push({
        at,
        entry: {
          key: key(),
          exerciseId: p.exerciseId,
          prescriptionId: p.id,
          planned: p,
          sets: setsFor(p, unit, stepBase),
          note: '',
        },
      });
    }
  });
  // Left over from a plan line that is gone, and never started.
  const gone = new Set(
    rest.filter(
      (e) =>
        e.prescriptionId !== undefined &&
        e.planned !== undefined &&
        e.note === '' &&
        e.sets.every((x) => !x.done),
    ),
  );
  const out = d.entries
    .filter((e) => !gone.has(e))
    .map((e) => ({ entry: linked.get(e) ?? e, at: lineOf.get(e) }));
  for (const m of missing) {
    // After the last entry of an earlier plan line; first if there is none.
    let after = -1;
    out.forEach((o, i) => {
      if (o.at !== undefined && o.at < m.at) after = i;
    });
    out.splice(after + 1, 0, { entry: m.entry, at: m.at });
  }
  return withRemoved(
    { ...d, entries: out.map((o) => o.entry) },
    [...removed].filter((id) => onPlan.has(id) && !claimed.has(id)),
  );
}

/** The draft with these plan lines marked removed (the field left off when there are none). */
function withRemoved(d: Draft, lines: string[]): Draft {
  const out = { ...d };
  delete out.removed;
  return lines.length > 0 ? { ...out, removed: lines } : out;
}

/** The plan line an entry stands for: its own, or the one it was swapped in for. */
const planLineOf = (e: DraftEntry) => e.prescriptionId ?? e.replaces;

/**
 * Take an exercise off the session. A planned one is marked removed, so reopening the session
 * doesn't bring it back, unless something else on the screen is still logged for its plan line.
 */
export function removeEntry(d: Draft, entryKey: string): Draft {
  const entry = d.entries.find((e) => e.key === entryKey);
  if (!entry) return d;
  const entries = d.entries.filter((e) => e.key !== entryKey);
  const line = planLineOf(entry);
  const others = d.removed ?? [];
  const mark =
    line !== undefined && !entries.some((e) => planLineOf(e) === line) && !others.includes(line);
  return withRemoved({ ...d, entries }, mark ? [...others, line] : others);
}

/** Undo removeEntry: the exercise goes back where it was and its plan line is no longer removed. */
export function restoreEntry(d: Draft, entry: DraftEntry, index: number): Draft {
  const entries = [...d.entries];
  entries.splice(Math.min(index, entries.length), 0, entry);
  const line = planLineOf(entry);
  return withRemoved(
    { ...d, entries },
    (d.removed ?? []).filter((id) => id !== line),
  );
}

const isBackOff = (e: DraftEntry) => e.planned?.load.kind === 'ofSingle' && !e.replaces;

/**
 * The exercises as Log shows them: a last warm-up, single and back-offs of one exercise in a row
 * are one group; everything else stands alone.
 */
export function entryGroups(entries: readonly DraftEntry[]): DraftEntry[][] {
  const runs: DraftEntry[][] = [];
  for (const e of entries) {
    const run = runs[runs.length - 1];
    if (!e.replaces && run?.every((x) => !x.replaces && x.exerciseId === e.exerciseId)) {
      run.push(e);
    } else runs.push([e]);
  }
  return runs.flatMap((run) => (run.slice(1).some(isBackOff) ? [run] : run.map((e) => [e])));
}

/**
 * Move an exercise one place up (-1) or down (1), its whole group with it and past the whole of a
 * neighbouring group; past either end, the draft is unchanged.
 */
export function moveEntry(d: Draft, entryKey: string, by: -1 | 1): Draft {
  const groups = entryGroups(d.entries);
  const from = groups.findIndex((g) => g.some((e) => e.key === entryKey));
  const to = from + by;
  if (from < 0 || to < 0 || to >= groups.length) return d;
  const [group] = groups.splice(from, 1);
  if (!group) return d;
  groups.splice(to, 0, group);
  return { ...d, entries: groups.flat() };
}

/** Finds an entry's single from an earlier day; see `earlierSingle`. */
export type EarlierSingleFor = (entry: DraftEntry) => EarlierSingle;
const noEarlier: EarlierSingleFor = () => null;

/**
 * The single a back-off entry counts from: its weight, `missed`, null when not done yet, or, when
 * no single is left above to do, the one from an earlier day (`earlier`), else `none`.
 */
export function singleFor(
  d: Draft,
  entry: DraftEntry,
  earlier: EarlierSingleFor = noEarlier,
): Weight | Exclude<EarlierSingle, null> | 'missed' | 'none' | null {
  const above = d.entries
    .slice(0, d.entries.indexOf(entry))
    .filter((e) => e.exerciseId === entry.exerciseId)
    .flatMap((e) => e.sets)
    .filter((s) => singleTag(s.tag))
    .map((s) => ({ ...s, load: s.load === null ? null : { value: s.load, unit: s.unit } }));
  const made = lastSingle(above.filter((s) => s.done));
  if (made) return made;
  // A missed single is 0 reps.
  if (above.some((s) => s.done && !s.made && s.reps === 0)) return 'missed';
  if (above.some((s) => !s.done && (s.reps ?? 1) <= 1)) return null;
  return earlier(entry) ?? 'none';
}

/**
 * Fill back-offs planned as a % of the single from the single they count from. Only sets not done
 * and still empty or as filled follow it: a finished set and a weight the athlete typed (or
 * cleared) stay. With no made single, a filled-in weight comes off again. Applying it twice
 * changes nothing.
 */
export function followSingle(d: Draft, earlier: EarlierSingleFor = noEarlier): Draft {
  return {
    ...d,
    entries: d.entries.map((entry) => {
      const load = entry.planned?.load;
      if (load?.kind !== 'ofSingle' || entry.replaces) return entry;
      const single = singleFor(d, entry, earlier);
      const weight =
        single !== null && typeof single === 'object' ? backOffWeight(single, load) : null;
      return {
        ...entry,
        sets: entry.sets.map((s) => {
          const was = s.fromSingle;
          const own = s.load === null ? was !== undefined : !sameWeight(s, was);
          if (!s.done && own) return s;
          const set = { ...s };
          delete set.fromSingle;
          if (s.done) return set;
          return weight
            ? { ...set, load: weight.value, unit: weight.unit, fromSingle: weight }
            : { ...set, load: null };
        }),
      };
    }),
  };
}

const sameWeight = (s: DraftSet, w: Weight | undefined) => s.load === w?.value && s.unit === w.unit;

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
      ...(e.replaces ? { replaces: e.replaces } : {}),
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
      ...(e.groove ? { groove: e.groove } : {}),
    })),
    notes: s.notes ?? '',
    bodyweight: s.bodyweight?.value ?? null,
    pain: s.pain ?? null,
    cardioMinutes: s.cardioMinutes ?? null,
    ...(s.gear ? { gear: s.gear } : {}),
    ...(s.removed?.length ? { removed: s.removed } : {}),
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

/**
 * Set `i` in `unit`, and the sets after it not done yet (the same machine reads the same unit).
 * Numbers stay as typed: the machine shows 64, so 64 is what was lifted, in its unit.
 */
export function withUnit(entry: DraftEntry, i: number, unit: Unit): DraftEntry {
  return {
    ...entry,
    sets: entry.sets.map((s, j) => (j === i || (j > i && !s.done) ? { ...s, unit } : s)),
  };
}

/**
 * An exercise added in Log, in the unit it was last logged in (the machine hasn't changed), else
 * a machine's default unit, else the athlete's.
 */
export function newEntry(
  exercise: { id: string; data: Exercise },
  unit: Unit,
  lastUnit?: Unit,
): DraftEntry {
  const u = lastUnit ?? (exercise.data.loadType === 'machine' ? exercise.data.defaultUnit : unit);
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

/** An entry with no link to the plan (neither following nor replacing a line). */
function unlinked(e: DraftEntry): DraftEntry {
  const copy = { ...e };
  delete copy.prescriptionId;
  delete copy.replaces;
  return copy;
}

/**
 * Swap a planned entry (none of its sets done yet) for another exercise, keeping its place and
 * planned sets. An entry of that exercise added by hand and not on the plan is folded in: its
 * sets are the swap's (so a swap made after the fact keeps what was logged). Swapping back to the
 * planned exercise undoes the swap.
 */
export function swapEntry(d: Draft, entryKey: string, exerciseId: string): Draft {
  const entry = d.entries.find((e) => e.key === entryKey);
  const line = entry?.prescriptionId ?? entry?.replaces;
  if (!entry || !line || entry.sets.some((s) => s.done)) return d;
  const byHand = d.entries.find(
    (e) =>
      e.key !== entryKey &&
      e.exerciseId === exerciseId &&
      (e.prescriptionId ?? e.replaces) === undefined,
  );
  const back = entry.planned?.exerciseId === exerciseId;
  const swapped: DraftEntry = {
    ...unlinked(entry),
    exerciseId,
    ...(back ? { prescriptionId: line } : { replaces: line }),
    ...(byHand ? { sets: byHand.sets, note: byHand.note || entry.note } : {}),
    ...(byHand?.groove ? { groove: byHand.groove } : {}),
  };
  return {
    ...d,
    entries: d.entries.flatMap((e) => (e.key === entryKey ? [swapped] : e === byHand ? [] : [e])),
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
      ...(e.replaces ? { replaces: e.replaces } : {}),
      sets,
      ...(e.note.trim() ? { note: e.note.trim() } : {}),
      ...(e.groove ? { groove: e.groove } : {}),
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
      ...(d.removed?.length ? { removed: d.removed } : {}),
    },
  };
}

/**
 * Where a draft is kept on this device. A planned day keeps one key whether it's opened from the
 * plan or as its saved session, so leaving partway and coming back finds the same sets.
 */
export function draftStorageKey(
  d: Pick<Draft, 'athleteId' | 'date' | 'planned' | 'sessionId'>,
): string {
  const what = d.planned
    ? `${d.planned.blockId}-${String(d.planned.week)}-${String(d.planned.day)}`
    : (d.sessionId ?? 'unplanned');
  return `draft:${d.athleteId}:${d.date}:${what}`;
}

const samePlanned = (a: Draft['planned'], b: Draft['planned']) =>
  a !== undefined && a.blockId === b?.blockId && a.week === b.week && a.day === b.day;

/**
 * The saved session a planned day already has (the same athlete's), so opening the day again, or
 * a draft of it left on a phone, never makes a second one.
 */
export function sessionForPlanned(
  sessions: readonly { id: string; data: Pick<Session, 'athleteId' | 'planned'> }[],
  athleteId: string,
  planned: Draft['planned'],
): string | undefined {
  return sessions.find(
    (s) => s.data.athleteId === athleteId && samePlanned(s.data.planned, planned),
  )?.id;
}

/**
 * What to do with a draft left on a phone when the app opens: save it as a new session, update
 * its session, or leave it. A draft whose changes were saved, whose session was deleted, or whose
 * planned day was logged some other way is left alone (it's dropped two weeks after its date).
 */
export function leftoverAction(
  d: Draft,
  sessions: readonly { id: string; data: Pick<Session, 'athleteId' | 'planned'> }[],
): 'create' | 'update' | null {
  if (d.unsaved === false) return null;
  if (d.sessionId) return sessions.some((s) => s.id === d.sessionId) ? 'update' : null;
  if (d.planned && sessionForPlanned(sessions, d.athleteId, d.planned)) return null;
  return 'create';
}

/** JSON with keys sorted, so two copies of a session compare by content. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

/**
 * The phone's copy of a day to open in Log, or null to open the server's session instead. The
 * phone's copy wins when it has changes the server doesn't, or holds the same sets (it also keeps
 * sets not done yet). A copy that never reached the server, or is older than the server's (edited
 * on another phone), gives way, so a day is never logged twice and a newer edit never lost. A
 * copy whose session was deleted elsewhere opens as new.
 */
export function phoneCopy(
  stored: Draft | null,
  saved: { id: string; data: Session } | undefined,
  unit: Unit,
  bodyweightLoad: (exerciseId: string) => boolean,
): Draft | null {
  if (!stored) return null;
  if (!saved) {
    if (!stored.sessionId) return stored;
    const fresh = { ...stored };
    delete fresh.sessionId;
    return fresh;
  }
  if (stored.sessionId !== saved.id) return null;
  if (stored.unsaved === true) return stored;
  const mine = toSession(stored, unit, bodyweightLoad);
  if (!mine.ok) return null;
  const theirs: Partial<Session> = { ...saved.data };
  delete theirs.createdAt;
  return canonical(mine.session) === canonical(theirs) ? stored : null;
}
