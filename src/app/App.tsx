/**
 * Routes. Signed out: the sign-in screen. Signed in: the data loads once, then the tabs.
 */
import { lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { SignIn } from '../features/auth/SignIn';
import { LogPage } from '../features/log/LogPage';
import { BlockPage } from '../features/plan/BlockPage';
import { PlanPage } from '../features/plan/PlanPage';
import { TodayPage } from '../features/today/TodayPage';
import { AppShell } from './AppShell';
import { AthleteProvider } from './AthleteProvider';
import { useData } from './dataContext';
import { DataProvider } from './DataProvider';
import { LeftoverDrafts } from './LeftoverDrafts';
import { SessionProvider } from './session';
import { useSession } from './sessionContext';
import { Button, Problem } from './ui';

// Loaded on first visit, so the app opens quickly; Today, Log and Plan stay in the main bundle
// for the gym.
const ProgressPage = lazy(() =>
  import('../features/progress/ProgressPage').then((m) => ({ default: m.ProgressPage })),
);
const BoardPage = lazy(() =>
  import('../features/board/BoardPage').then((m) => ({ default: m.BoardPage })),
);
const ReviewPage = lazy(() =>
  import('../features/review/ReviewPage').then((m) => ({ default: m.ReviewPage })),
);
const MorePage = lazy(() =>
  import('../features/more/MorePage').then((m) => ({ default: m.MorePage })),
);

function Loaded() {
  const { data, loading, error, reload } = useData();
  if (loading && !data) {
    return (
      <p role="status" className="mx-auto max-w-160 px-4 pt-10 text-iron-2">
        Loading your training…
      </p>
    );
  }
  if (!data) {
    return (
      <div className="mx-auto flex max-w-160 flex-col gap-4 px-4 pt-10">
        <Problem>{error ?? 'Could not load your data.'}</Problem>
        <div>
          <Button onClick={() => void reload()}>Try again</Button>
        </div>
      </div>
    );
  }
  return (
    <AthleteProvider>
      <LeftoverDrafts />
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/today" replace />} />
          <Route path="today" element={<TodayPage />} />
          <Route path="log" element={<LogPage />} />
          <Route path="plan" element={<PlanPage />} />
          <Route path="plan/:blockId" element={<BlockPage />} />
          <Route path="progress" element={<ProgressPage />} />
          <Route path="board" element={<BoardPage />} />
          <Route path="review" element={<ReviewPage />} />
          <Route path="more" element={<MorePage />} />
          <Route path="*" element={<Navigate to="/today" replace />} />
        </Route>
      </Routes>
    </AthleteProvider>
  );
}

function Screens() {
  const { state } = useSession();
  if (state === 'checking') {
    return (
      <p className="sr-only" role="status">
        Checking sign-in…
      </p>
    );
  }
  if (state !== 'signed-in') return <SignIn />;
  return (
    <DataProvider>
      <Loaded />
    </DataProvider>
  );
}

export function App() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <Screens />
      </BrowserRouter>
    </SessionProvider>
  );
}
