/** Which athlete the per-person screens show (the name tabs). */
import { createContext, use } from 'react';
import type { Rec } from './dataContext';
import type { Athlete } from '../lib/schemas';

export interface AthleteValue {
  /** Active (not archived) athletes in tab order. */
  athletes: Rec<Athlete>[];
  selected: Rec<Athlete> | null;
  select: (id: string) => void;
}

export const AthleteContext = createContext<AthleteValue | null>(null);

export function useAthlete(): AthleteValue {
  const value = use(AthleteContext);
  if (!value) throw new Error('useAthlete needs an AthleteProvider');
  return value;
}

/** Per-device convenience: the last athlete shown. */
export const SELECTED_KEY = 'athlete';
