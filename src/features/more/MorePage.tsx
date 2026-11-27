/**
 * More: athletes, appearance, your data (backup, export, import) and signing out.
 * Also each athlete's targets and the shared exercise library.
 */
import { useId, useState } from 'react';
import { ApiError } from '../../app/api';
import { useAppData, useData } from '../../app/dataContext';
import { downloadFile } from '../../app/download';
import { useSession } from '../../app/sessionContext';
import { readAppearance, setAppearance, type Appearance } from '../../app/theme';
import { Button, Page, Problem } from '../../app/ui';
import { formatDay, todayIn } from '../../lib/dates';
import { backupAge, daysAgo, formatWhen } from '../../lib/status';
import { AthletesSection } from './AthletesSection';
import { ExercisesSection } from './ExercisesSection';
import { ImportSection } from './ImportSection';
import { RemindersSection } from './RemindersSection';
import { TargetsSection } from './TargetsSection';

function AppearanceSection() {
  const heading = useId();
  const [value, setValue] = useState<Appearance>(readAppearance);
  const options: [Appearance, string][] = [
    ['system', 'System'],
    ['light', 'Light'],
    ['dark', 'Dark'],
  ];
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <h2 id={heading} className="text-lead font-semibold">
        Appearance
      </h2>
      <div role="radiogroup" aria-labelledby={heading} className="flex gap-2">
        {options.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={value === key}
            onClick={() => {
              setValue(key);
              setAppearance(key);
            }}
            className={`min-h-11 flex-1 rounded-md border px-3 ${
              value === key
                ? 'border-iron bg-iron text-on-iron font-semibold'
                : 'border-hairline bg-surface'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="text-small text-iron-2">Saved on this device only.</p>
    </section>
  );
}

function DataSection() {
  const heading = useId();
  const problemsHeading = useId();
  const { status } = useAppData();
  const { reload } = useData();
  const age = backupAge(status.lastBackupAt, new Date());
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function download(action: 'backup' | 'export') {
    setBusy(action);
    setError(null);
    setMessage(null);
    try {
      const name = await downloadFile(`/api/download/${action}`);
      setMessage(`Saved ${name}.`);
      // The server notes when a backup finished; reload so "Last backup" shows it.
      if (action === 'backup') await reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The download failed. Try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <h2 id={heading} className="text-lead font-semibold">
        Your data
      </h2>
      <p className="text-iron-2">
        The backup is every record still encrypted; only your keys open it. The export is a readable
        copy for you, not a backup.
      </p>
      <p>
        {status.lastBackupAt === null || age.days === null
          ? 'No backup downloaded yet.'
          : `Last backup downloaded ${daysAgo(age.days)}, ${formatDay(todayIn(new Date(status.lastBackupAt)))}.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy !== null} onClick={() => void download('backup')}>
          {busy === 'backup' ? 'Downloading…' : 'Download backup'}
        </Button>
        <Button kind="quiet" disabled={busy !== null} onClick={() => void download('export')}>
          {busy === 'export' ? 'Downloading…' : 'Download export'}
        </Button>
      </div>
      <div role="status" aria-live="polite" className="empty:sr-only">
        {message && <p>{message}</p>}
      </div>
      <div role="alert" className="empty:sr-only">
        {error && <Problem>{error}</Problem>}
      </div>
      <h3 id={problemsHeading} className="font-semibold">
        Server problems
      </h3>
      {status.problems.length === 0 ? (
        <p className="text-iron-2">None in the last 7 days.</p>
      ) : (
        <>
          <p className="text-iron-2">
            Errors the app hit in the last 7 days. Each lists only where and what kind; no training
            data is kept.
          </p>
          <ul aria-labelledby={problemsHeading} className="flex flex-col gap-1">
            {status.problems.map((p, i) => (
              <li key={i}>
                {formatWhen(p.at)}: {p.route} ({p.method}), {p.error}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function AccountSection() {
  const heading = useId();
  const { signOut, signOutEverywhere } = useSession();
  const [error, setError] = useState<string | null>(null);
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <h2 id={heading} className="text-lead font-semibold">
        Sign-in
      </h2>
      <div className="flex flex-wrap gap-2">
        <Button kind="quiet" onClick={() => void signOut()}>
          Sign out
        </Button>
        <Button
          kind="subtle"
          onClick={() => {
            signOutEverywhere().catch(() => {
              setError('Couldn’t sign out every device. Try again.');
            });
          }}
        >
          Sign out on every device
        </Button>
      </div>
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
    </section>
  );
}

export function MorePage() {
  return (
    <Page title="More">
      <AthletesSection />
      <TargetsSection />
      <RemindersSection />
      <ExercisesSection />
      <AppearanceSection />
      <DataSection />
      <ImportSection />
      <AccountSection />
    </Page>
  );
}
