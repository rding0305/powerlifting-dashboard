/**
 * The browser side of workout reminders (spec part 7): can this phone get them, and signing it up
 * or off. The server only ever learns the push address and its keys.
 */
import { api } from './api';

/** Which person this phone's reminders are for (per device). */
const PHONE_KEY = 'push-athlete';

export type Support = 'ok' | 'install' | 'unsupported';

/** ok; install: an iPhone that must add the app to the Home Screen first; unsupported. */
export function pushSupport(): Support {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
    return 'ok';
  }
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const installed =
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches) ||
    (navigator as { standalone?: boolean }).standalone === true;
  return ios && !installed ? 'install' : 'unsupported';
}

export function phoneIsFor(): string | null {
  try {
    return window.localStorage.getItem(PHONE_KEY);
  } catch {
    return null;
  }
}

function remember(athleteId: string | null) {
  try {
    if (athleteId) window.localStorage.setItem(PHONE_KEY, athleteId);
    else window.localStorage.removeItem(PHONE_KEY);
  } catch {
    // Storage blocked: the phone still gets reminders; this screen just can't say whose.
  }
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'ok') return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/**
 * Ask for permission (call straight from a tap: iPhones only ask from one), sign this phone up and
 * tell the server whose reminders it gets. 'blocked' when notifications aren't allowed.
 */
export async function signUpThisPhone(
  athleteId: string,
  publicKey: string,
): Promise<'on' | 'blocked'> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'blocked';
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    }));
  const json = sub.toJSON();
  await api('/api/edit/push-on', {
    body: {
      athleteId,
      subscription: {
        endpoint: json.endpoint,
        keys: { p256dh: json.keys?.['p256dh'], auth: json.keys?.['auth'] },
      },
    },
  });
  remember(athleteId);
  return 'on';
}

export async function signOffThisPhone(): Promise<void> {
  const sub = await currentSubscription();
  if (sub) {
    await api('/api/edit/push-off', { body: { endpoint: sub.endpoint } });
    await sub.unsubscribe();
  }
  remember(null);
}
