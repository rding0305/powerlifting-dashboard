/** Everything the signed-in app reads, and the writes, shared by every tab. */
import { createContext, use } from 'react';
import type {
  Athlete,
  Block,
  DayLog,
  Exercise,
  Idea,
  Meet,
  Note,
  Session,
  Target,
} from '../lib/schemas';
import type { AppStatus } from '../lib/status';

export interface Rec<T> {
  id: string;
  data: T;
}

export interface AppData {
  athletes: Rec<Athlete>[];
  exercises: Rec<Exercise>[];
  blocks: Rec<Block>[];
  meets: Rec<Meet>[];
  notes: Rec<Note>[];
  /** The parking lot: ideas saved for a later block. */
  ideas: Rec<Idea>[];
  targets: Rec<Target>[];
  sessions: Rec<Session>[];
  days: Rec<DayLog>[];
  /** Last backup and recent server problems. */
  status: AppStatus;
  /** The key phones sign up for workout reminders with, or null when the server isn't set up. */
  push: { publicKey: string } | null;
}

export type SavableKind =
  'athlete' | 'exercise' | 'block' | 'meet' | 'note' | 'idea' | 'target' | 'session';
export type DeletableKind = 'block' | 'meet' | 'note' | 'idea' | 'target' | 'session' | 'day';

export interface DayValues {
  bodyweight?: { value: number; unit: 'lb' | 'kg' } | null;
  calories?: number | null;
  protein?: number | null;
  carbs?: number | null;
  fat?: number | null;
  steps?: number | null;
  inclineWalk?: { done: boolean; minutes?: number } | null;
  sleepHours?: number | null;
  note?: string | null;
}

export interface DataValue {
  data: AppData | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  /** `expected`: the version the change was made to, when that may not be the one now loaded. */
  save: (
    kind: SavableKind,
    id: string | undefined,
    data: object,
    expected?: object,
  ) => Promise<string>;
  remove: (kind: DeletableKind, id: string) => Promise<void>;
  /** One exercise logged under two names: `from` becomes `into` everywhere and is removed. */
  mergeExercise: (from: string, into: string) => Promise<{ sessions: number; blocks: number }>;
  saveDay: (athleteId: string, date: string, values: DayValues) => Promise<void>;
}

export const DataContext = createContext<DataValue | null>(null);

export function useData(): DataValue {
  const value = use(DataContext);
  if (!value) throw new Error('useData needs a DataProvider');
  return value;
}

/** The loaded data; only for screens rendered after loading finished. */
export function useAppData(): AppData {
  const { data } = useData();
  if (!data) throw new Error('useAppData before data loaded');
  return data;
}
