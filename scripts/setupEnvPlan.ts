/**
 * Pure planning logic for `npm run setup-env`. Decides which Vercel env vars to add, keep or
 * replace, and validates what the person types. The interactive CLI is scripts/setup-env.ts.
 */
import { randomBytes } from 'node:crypto';

export type Group = 'dev' | 'production';
export type Environment = 'development' | 'preview' | 'production';

export interface Target {
  environment: Environment;
  /** Sensitive values can't be read back from Vercel. Development values must stay readable. */
  sensitive: boolean;
}

export type Source = 'generated' | 'prompted' | 'fixed';
export type Action = 'add' | 'keep' | 'replace' | 'ask';

export interface PlanItem {
  name: string;
  source: Source;
  action: Action;
  /** Only for fixed values, which are not secret. */
  value?: string;
}

/** Encryption keys: replacing one makes every stored record unreadable, so never overwrite. */
const PERMANENT_KEYS = ['DATA_KEY_V1', 'ID_HMAC_KEY'] as const;
/** Rotating this signs everyone out. */
const ROTATABLE_SECRETS = ['SESSION_SECRET'] as const;
/**
 * Workout reminders (spec part 7). The VAPID pair is made together: replacing it means every phone
 * has to sign up again, so an existing pair is kept. The cron secret only has to match Vercel's.
 */
export const VAPID_KEYS = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'] as const;
const REMINDER_SECRETS = ['CRON_SECRET'] as const;
const PROMPTED = ['APP_USERNAME', 'APP_PASSWORD_HASH', 'MONGODB_URI'] as const;
const FIXED: Record<string, string> = { MONGODB_DB: 'lifting' };

export function targetsFor(group: Group): Target[] {
  return group === 'dev'
    ? [
        { environment: 'development', sensitive: false },
        { environment: 'preview', sensitive: true },
      ]
    : [{ environment: 'production', sensitive: true }];
}

/** Decide what to do with each variable, given the names that already exist in the targets. */
export function planVariables(
  existing: ReadonlySet<string>,
  group: Group,
  options: { rotateSessionSecrets: boolean },
): PlanItem[] {
  const plan: PlanItem[] = [];
  for (const name of PERMANENT_KEYS) {
    plan.push({ name, source: 'generated', action: existing.has(name) ? 'keep' : 'add' });
  }
  for (const name of ROTATABLE_SECRETS) {
    const action = !existing.has(name) ? 'add' : options.rotateSessionSecrets ? 'replace' : 'keep';
    plan.push({ name, source: 'generated', action });
  }
  // Half a pair is no use: if either is missing, both are made fresh.
  const pairComplete = VAPID_KEYS.every((name) => existing.has(name));
  for (const name of VAPID_KEYS) {
    const action = pairComplete ? 'keep' : existing.has(name) ? 'replace' : 'add';
    plan.push({ name, source: 'generated', action });
  }
  for (const name of REMINDER_SECRETS) {
    plan.push({ name, source: 'generated', action: existing.has(name) ? 'keep' : 'add' });
  }
  const prompted: string[] = [...PROMPTED];
  // Previews get their own URL from Vercel; only production needs a fixed public URL.
  if (group === 'production') prompted.push('PUBLIC_BASE_URL');
  for (const name of prompted) {
    plan.push({ name, source: 'prompted', action: existing.has(name) ? 'ask' : 'add' });
  }
  for (const [name, value] of Object.entries(FIXED)) {
    plan.push({ name, source: 'fixed', action: existing.has(name) ? 'keep' : 'add', value });
  }
  return plan;
}

/**
 * Generated secrets present in some targets but not others. Adding a fresh value to the missing
 * target would give dev and preview different keys for the same database (or a target with no
 * session secret at all), so the script stops instead.
 */
export function checkGeneratedConsistency(
  lists: ReadonlyMap<string, ReadonlySet<string>>,
  environments: readonly Environment[],
): string[] {
  return [...PERMANENT_KEYS, ...ROTATABLE_SECRETS, ...VAPID_KEYS, ...REMINDER_SECRETS].filter(
    (name) => {
      const present = environments.filter((env) => lists.get(env)?.has(name) ?? false).length;
      return present > 0 && present < environments.length;
    },
  );
}

/** Names set in any of the given environments. */
export function existingAcross(
  lists: ReadonlyMap<string, ReadonlySet<string>>,
  environments: readonly Environment[],
): Set<string> {
  const out = new Set<string>();
  for (const env of environments) for (const name of lists.get(env) ?? []) out.add(name);
  return out;
}

/** Null if acceptable: same rule as the server (https only). */
export function validatePublicUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.hostname) return null;
  } catch {
    // fall through
  }
  return 'Enter a full https:// URL, e.g. https://your-app.vercel.app';
}

/** Null if acceptable, otherwise a message for the person. */
export function validatePassword(password: string): string | null {
  if (password.length < 12) return 'Use at least 12 characters. A few random words works well.';
  if (new TextEncoder().encode(password).length > 72) {
    return 'Keep it under 72 bytes; bcrypt ignores anything longer.';
  }
  return null;
}

/** The cluster host from a MongoDB URI, for confirmation. Never returns credentials. */
export function mongoHost(uri: string): string | null {
  const match = /^mongodb(?:\+srv)?:\/\/([^/?]+)/.exec(uri.trim());
  if (!match?.[1]) return null;
  // Credentials end at the LAST '@' (an unencoded '@' may appear inside the password).
  const authority = match[1];
  const host = authority.slice(authority.lastIndexOf('@') + 1).split(',')[0] ?? '';
  return /^[A-Za-z0-9.-]+(?::\d+)?$/.test(host) ? host : null;
}

/** Names per environment from `vercel env ls --json`. Values are ignored and never returned. */
export function parseEnvList(json: unknown): Map<string, Set<string>> {
  const items: unknown = Array.isArray(json) ? json : (json as { envs?: unknown } | null)?.envs;
  if (!Array.isArray(items)) {
    throw new Error('Could not read the Vercel env list. Stopping so nothing is overwritten.');
  }
  const lists = new Map<string, Set<string>>();
  for (const item of items as unknown[]) {
    const { key, target } = (item ?? {}) as { key?: unknown; target?: unknown };
    if (typeof key !== 'string') continue;
    const targets = Array.isArray(target) ? target : [target];
    for (const t of targets) {
      if (typeof t !== 'string') continue;
      let set = lists.get(t);
      if (!set) {
        set = new Set();
        lists.set(t, set);
      }
      set.add(key);
    }
  }
  return lists;
}

/** 32 random bytes, base64-encoded. */
export function generateKey(): string {
  return randomBytes(32).toString('base64');
}

/**
 * On Windows the Vercel CLI is a .cmd shim that must run through a shell, so every argument is
 * checked to be a plain token first. Values are never passed as arguments, only on stdin.
 */
export function assertSafeArgs(args: readonly string[]): void {
  for (const arg of args) {
    if (!/^[A-Za-z0-9_.,=-]+$/.test(arg)) throw new Error('Refusing to run an unsafe argument');
  }
}
