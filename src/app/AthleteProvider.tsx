import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { sortAthletes } from '../lib/schemas';
import { AthleteContext, SELECTED_KEY } from './athleteContext';
import { useAppData } from './dataContext';

function readSaved(): string | null {
  try {
    return window.localStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
}

export function AthleteProvider({ children }: { children: ReactNode }) {
  const data = useAppData();
  const [chosen, setChosen] = useState<string | null>(readSaved);
  const athletes = useMemo(
    () => sortAthletes(data.athletes.filter((a) => !a.data.archived)),
    [data.athletes],
  );
  const selected = athletes.find((a) => a.id === chosen) ?? athletes[0] ?? null;

  const select = useCallback((id: string) => {
    setChosen(id);
    try {
      window.localStorage.setItem(SELECTED_KEY, id);
    } catch {
      // Storage blocked: the choice lasts until the page reloads.
    }
  }, []);

  const value = useMemo(() => ({ athletes, selected, select }), [athletes, selected, select]);
  return <AthleteContext value={value}>{children}</AthleteContext>;
}
