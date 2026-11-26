/**
 * The app shell for plan step 3: sign-in, then a placeholder home with sign-out. The tabs
 * (Today, Plan, Progress, Review, More) replace the placeholder in phase 4.
 */
import { SignIn } from '../features/auth/SignIn';
import { ImportSection } from '../features/more/ImportSection';
import { SessionProvider } from './session';
import { useSession } from './sessionContext';
import { Button, Page } from './ui';

function Home() {
  const { signOut } = useSession();
  return (
    <Page
      title="Powerlifting"
      actions={
        <Button kind="quiet" onClick={() => void signOut()}>
          Sign out
        </Button>
      }
    >
      <p className="text-iron-2">
        Signed in. Logging, blocks and reports arrive here next, one phase at a time.
      </p>
      <ImportSection />
    </Page>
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
  return state === 'signed-in' ? <Home /> : <SignIn />;
}

export function App() {
  return (
    <SessionProvider>
      <Screens />
    </SessionProvider>
  );
}
