/**
 * Routes. Signed out: the sign-in screen. Signed in: the data loads once, then the tabs.
 */
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { SignIn } from '../features/auth/SignIn';
import { MorePage } from '../features/more/MorePage';
import { Later } from '../features/placeholder/Later';
import { AppShell } from './AppShell';
import { AthleteProvider } from './AthleteProvider';
import { useData } from './dataContext';
import { DataProvider } from './DataProvider';
import { SessionProvider } from './session';
import { useSession } from './sessionContext';
import { Button, Problem } from './ui';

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
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/today" replace />} />
          <Route
            path="today"
            element={
              <Later
                title="Today"
                what="Today's planned session with last week's numbers, logging, and the daily log."
                when="the next update"
              />
            }
          />
          <Route
            path="plan"
            element={
              <Later title="Plan" what="Blocks as week-by-day grids you can edit." when="phase 4" />
            }
          />
          <Route
            path="progress"
            element={
              <Later
                title="Progress"
                what="e1RM per lift, weekly sets, RPE and rep-time drift, and the weight chart."
                when="phase 5"
              />
            }
          />
          <Route
            path="board"
            element={
              <Later
                title="Board"
                what="The Logging and Healthy-habits leaderboards."
                when="phase 5"
              />
            }
          />
          <Route
            path="review"
            element={
              <Later
                title="Review"
                what="Weekly and block reports with Done, Not now and Apply."
                when="phase 6"
              />
            }
          />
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
