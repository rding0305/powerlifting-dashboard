/**
 * Server configuration, validated once. Error messages name the variables that are wrong but
 * never include their values, because startup errors end up in logs.
 */
import { z } from 'zod';

const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

const base64Key = (minBytes: number) =>
  z.string().refine((v) => Buffer.from(v, 'base64').length >= minBytes, {
    message: `must be at least ${minBytes} bytes, base64-encoded`,
  });

function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

const envSchema = z.object({
  APP_USERNAME: z.string().min(1).max(64),
  APP_PASSWORD_HASH: z.string().regex(BCRYPT_HASH),
  SESSION_SECRET: base64Key(32),
  MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//),
  MONGODB_DB: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,38}$/)
    .default('lifting'),
  PUBLIC_BASE_URL: z
    .url()
    .refine((v) => {
      const u = new URL(v);
      return u.protocol === 'https:' || (u.protocol === 'http:' && isLocalHost(u.hostname));
    }, 'must be https (http only for localhost)')
    .optional(),
  // Workout reminders (spec part 7): the push key pair and the secret Vercel's cron sends.
  // All optional: without them the app works and reminders are simply off.
  VAPID_PUBLIC_KEY: z
    .string()
    .regex(/^[A-Za-z0-9_-]{80,100}$/)
    .optional(),
  VAPID_PRIVATE_KEY: z
    .string()
    .regex(/^[A-Za-z0-9_-]{40,50}$/)
    .optional(),
  CRON_SECRET: z.string().min(32).max(200).optional(),
  // System variables Vercel sets on every deployment (hostnames, no scheme).
  VERCEL_ENV: z.string().optional(),
  VERCEL_URL: z.string().optional(),
  VERCEL_BRANCH_URL: z.string().optional(),
  VERCEL_PROJECT_PRODUCTION_URL: z.string().optional(),
});

export interface ServerEnv {
  username: string;
  passwordHash: string;
  sessionSecret: Uint8Array;
  mongoUri: string;
  mongoDb: string;
  /** The app's canonical origin. */
  publicOrigin: string;
  /** Every origin our own pages may be served from; writes must come from one of these. */
  allowedOrigins: string[];
  /** The push key pair for reminders, or null when not set up. */
  push: { publicKey: string; privateKey: string } | null;
  /** What Vercel's cron sends as a bearer token, or null when not set up. */
  cronSecret: string | null;
}

const HOSTNAME = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

/** https origin for a Vercel-provided hostname, or undefined if absent or malformed. */
function vercelOrigin(host: string | undefined): string | undefined {
  return host && HOSTNAME.test(host) ? `https://${host.toLowerCase()}` : undefined;
}

const LOCAL_DEV_HOST = /^localhost:\d{1,5}$/;

/** `vercel dev` sets VERCEL_URL to localhost:<port>; only honored in the development environment. */
function localDevOrigin(
  vercelEnv: string | undefined,
  host: string | undefined,
): string | undefined {
  return vercelEnv === 'development' && host && LOCAL_DEV_HOST.test(host)
    ? `http://${host}`
    : undefined;
}

function fail(names: string[]): never {
  throw new Error(`Invalid or missing environment variables: ${names.join(', ')}`);
}

/** Parse and normalize the server environment. Throws listing only the offending variable names. */
export function parseServerEnv(env: Readonly<Record<string, string | undefined>>): ServerEnv {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    fail([...new Set(parsed.error.issues.map((i) => String(i.path[0])))].sort());
  }
  const e = parsed.data;
  // Half a key pair is a mistake, not "off".
  if ((e.VAPID_PUBLIC_KEY === undefined) !== (e.VAPID_PRIVATE_KEY === undefined)) {
    fail(['VAPID_PRIVATE_KEY', 'VAPID_PUBLIC_KEY']);
  }
  const deployment = vercelOrigin(e.VERCEL_URL) ?? localDevOrigin(e.VERCEL_ENV, e.VERCEL_URL);
  const branch = vercelOrigin(e.VERCEL_BRANCH_URL);
  const production = vercelOrigin(e.VERCEL_PROJECT_PRODUCTION_URL);

  const publicOrigin = e.PUBLIC_BASE_URL
    ? new URL(e.PUBLIC_BASE_URL).origin
    : e.VERCEL_ENV === 'production'
      ? (production ?? deployment)
      : (branch ?? deployment);
  if (!publicOrigin) fail(['PUBLIC_BASE_URL']);

  const allowedOrigins = [
    ...new Set(
      [publicOrigin, branch, deployment, production].filter((o): o is string => o !== undefined),
    ),
  ];

  return {
    username: e.APP_USERNAME,
    passwordHash: e.APP_PASSWORD_HASH,
    sessionSecret: Buffer.from(e.SESSION_SECRET, 'base64'),
    mongoUri: e.MONGODB_URI,
    mongoDb: e.MONGODB_DB,
    publicOrigin,
    allowedOrigins,
    push:
      e.VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY
        ? { publicKey: e.VAPID_PUBLIC_KEY, privateKey: e.VAPID_PRIVATE_KEY }
        : null,
    cronSecret: e.CRON_SECRET ?? null,
  };
}
