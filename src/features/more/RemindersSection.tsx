/**
 * Workout reminders for the selected person (spec part 7): their on/off switch, and signing this
 * phone up for them. A phone gets one person's reminders.
 */
import { useEffect, useId, useState } from 'react';
import { ApiError } from '../../app/api';
import { useAthlete } from '../../app/athleteContext';
import { useAppData, useData } from '../../app/dataContext';
import {
  currentSubscription,
  phoneIsFor,
  pushSupport,
  signOffThisPhone,
  signUpThisPhone,
} from '../../app/push';
import { Segmented } from '../../app/Segmented';
import { Button, Problem } from '../../app/ui';

const SWITCH = [
  ['on', 'On'],
  ['off', 'Off'],
] as const;

export function RemindersSection() {
  const heading = useId();
  const { selected } = useAthlete();
  const data = useAppData();
  const { save } = useData();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(
    () => typeof Notification !== 'undefined' && Notification.permission === 'denied',
  );
  // Whose reminders this phone gets right now (null: none), once checked.
  const [phone, setPhone] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    currentSubscription().then(
      (sub) => {
        if (live) setPhone(sub ? phoneIsFor() : null);
      },
      () => {
        if (live) setPhone(null);
      },
    );
    return () => {
      live = false;
    };
  }, []);

  if (!selected) return null;
  const name = selected.data.name;
  const on = selected.data.reminders === true;
  const support = pushSupport();
  const other = phone ? data.athletes.find((a) => a.id === phone && a.id !== selected.id) : null;

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That didn’t work. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <h2 id={heading} className="text-lead font-semibold">
        Workout reminders
      </h2>
      <p className="text-iron-2">
        A notification around 8 AM Pacific on days {name} has a planned session. None on rest days,
        skipped days, or once the day is logged.
      </p>
      <Segmented
        label={`Reminders for ${name}`}
        hideLabel={false}
        options={SWITCH}
        value={on ? 'on' : 'off'}
        onChange={(v) => {
          if (busy) return;
          void run(async () => {
            await save('athlete', selected.id, { ...selected.data, reminders: v === 'on' });
          });
        }}
      />
      {on && (
        <div className="flex flex-col items-start gap-2">
          {data.push === null ? (
            <p className="text-iron-2">Reminders aren’t set up on the server yet.</p>
          ) : support === 'install' ? (
            <p>
              On an iPhone, add this app to the Home Screen first: in Safari tap Share, then Add to
              Home Screen. Open it from there and come back here.
            </p>
          ) : support === 'unsupported' ? (
            <p className="text-iron-2">This browser can’t show notifications.</p>
          ) : blocked ? (
            <p>
              Notifications are blocked for this app. Allow them in your phone’s settings
              (Notifications), then come back here.
            </p>
          ) : phone === selected.id ? (
            <>
              <p>This phone gets {name}’s reminders.</p>
              <Button
                kind="subtle"
                disabled={busy}
                onClick={() => {
                  void run(async () => {
                    await signOffThisPhone();
                    setPhone(null);
                  });
                }}
              >
                Stop on this phone
              </Button>
            </>
          ) : (
            <>
              {other && (
                <p className="text-iron-2">
                  This phone gets {other.data.name}’s reminders now; this moves them to {name}.
                </p>
              )}
              <Button
                disabled={busy || phone === undefined}
                onClick={() => {
                  const key = data.push?.publicKey;
                  if (!key) return;
                  void run(async () => {
                    const result = await signUpThisPhone(selected.id, key);
                    if (result === 'blocked') setBlocked(true);
                    else setPhone(selected.id);
                  });
                }}
              >
                Get reminders on this phone
              </Button>
            </>
          )}
        </div>
      )}
      <div role="alert">{error && <Problem>{error}</Problem>}</div>
    </section>
  );
}
