/** Progress: Lifts · Weight · Habits, the view kept in the address (?view=) so Back works. */
import { useSearchParams } from 'react-router';
import { Segmented } from '../../app/Segmented';
import { Page } from '../../app/ui';
import { HabitsView } from './HabitsView';
import { LiftsView } from './LiftsView';
import { WeightView } from './WeightView';

const VIEWS = [
  ['lifts', 'Lifts'],
  ['weight', 'Weight'],
  ['habits', 'Habits'],
] as const;
type View = (typeof VIEWS)[number][0];

export function ProgressPage() {
  const [params, setParams] = useSearchParams();
  const view: View = VIEWS.find(([k]) => k === params.get('view'))?.[0] ?? 'lifts';
  return (
    <Page title="Progress">
      <Segmented
        label="View"
        options={VIEWS}
        value={view}
        onChange={(v) => {
          setParams(v === 'lifts' ? {} : { view: v }, { replace: true });
        }}
      />
      {view === 'lifts' && <LiftsView />}
      {view === 'weight' && <WeightView />}
      {view === 'habits' && <HabitsView />}
    </Page>
  );
}
