/** Progress: Lifts, Accessories, Training, Weight and Habits; the view is kept in the address (?view=) so Back works. */
import { useSearchParams } from 'react-router';
import { Segmented } from '../../app/Segmented';
import { Page } from '../../app/ui';
import { AccessoriesView } from './AccessoriesView';
import { HabitsView } from './HabitsView';
import { LiftsView } from './LiftsView';
import { TrainingView } from './TrainingView';
import { WeightView } from './WeightView';

const VIEWS = [
  ['lifts', 'Lifts'],
  ['accessories', 'Accessories'],
  ['training', 'Training'],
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
      {view === 'accessories' && <AccessoriesView />}
      {view === 'training' && <TrainingView />}
      {view === 'weight' && <WeightView />}
      {view === 'habits' && <HabitsView />}
    </Page>
  );
}
