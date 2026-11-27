/**
 * npm run setup-env [-- --group=dev|production] [--rotate-session-secrets]
 *
 * Interactive, local-only setup of the app's Vercel environment variables. Run it yourself in a
 * terminal: it asks for passwords and keys with hidden typing and sends each value to
 * `vercel env add` on stdin, never as a command-line argument and never to the screen (except the
 * one-time, opt-in display of new encryption keys for your password manager).
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import bcrypt from 'bcryptjs';
import webpush from 'web-push';
import {
  assertSafeArgs,
  checkGeneratedConsistency,
  existingAcross,
  generateKey,
  mongoHost,
  parseEnvList,
  planVariables,
  targetsFor,
  validatePassword,
  validatePublicUrl,
  type Group,
  type PlanItem,
} from './setupEnvPlan.js';
import { askHidden, ask, confirm, required, say } from './prompt.js';

/** Run the Vercel CLI. Arguments are plain tokens only; any value goes through stdin. */
function vercel(args: string[], input?: string): Promise<{ code: number; stdout: string }> {
  assertSafeArgs(args);
  return new Promise((resolve, reject) => {
    const child = spawn('vercel', args, {
      shell: process.platform === 'win32',
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => (stdout += chunk));
    child.on('error', reject);
    // If the CLI exits before reading stdin, the write fails with EPIPE; the exit code reports it.
    child.stdin.on('error', () => undefined);
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout });
    });
    if (input !== undefined) child.stdin.write(input);
    child.stdin.end();
  });
}

async function promptValue(item: PlanItem, group: Group): Promise<string | null> {
  switch (item.name) {
    case 'APP_USERNAME':
      return required(() => ask('Shared username (everyone types this to sign in): '));
    case 'APP_PASSWORD_HASH': {
      for (;;) {
        const pw = await askHidden('Shared password (hidden): ');
        const problem = validatePassword(pw);
        if (problem) {
          say(problem);
          continue;
        }
        if ((await askHidden('Type it again: ')) !== pw) {
          say("Those didn't match. Try again.");
          continue;
        }
        say('Hashing (bcrypt, cost 12)…');
        return bcrypt.hash(pw, 12);
      }
    }
    case 'MONGODB_URI': {
      for (;;) {
        const uri = await askHidden(`Atlas connection string for lifting-${group} (hidden): `);
        const host = mongoHost(uri);
        if (!host) {
          say('That is not a mongodb:// or mongodb+srv:// connection string.');
          continue;
        }
        if (await confirm(`Cluster host is ${host}. Is that the lifting-${group} cluster?`))
          return uri;
      }
    }
    case 'PUBLIC_BASE_URL': {
      for (;;) {
        const url = await ask(
          'Public URL, e.g. https://your-app.vercel.app (blank uses Vercel’s production domain): ',
        );
        if (!url) return null;
        const problem = validatePublicUrl(url);
        if (!problem) return url;
        say(problem);
      }
    }
    default:
      throw new Error(`No prompt for ${item.name}`);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const groupArg = args.find((a) => a.startsWith('--group='))?.split('=')[1];
  const rotateSessionSecrets = args.includes('--rotate-session-secrets');

  if (!existsSync('.vercel/project.json')) {
    say('This folder is not linked to a Vercel project yet. Run `vercel link` first.');
    process.exitCode = 1;
    return;
  }

  const group: Group =
    groupArg === 'dev' || groupArg === 'production'
      ? groupArg
      : (await ask('Set up which environment? Type dev or production: ')) === 'production'
        ? 'production'
        : 'dev';
  const targets = targetsFor(group);
  const environments = targets.map((t) => t.environment);
  say(`\nConfiguring ${group}: ${environments.join(' + ')}`);

  const listed = await vercel(['env', 'ls', '--json']);
  if (listed.code !== 0)
    throw new Error('`vercel env ls` failed. Are you logged in (`vercel login`)?');
  const lists = parseEnvList(JSON.parse(listed.stdout) as unknown);

  const split = checkGeneratedConsistency(lists, environments);
  if (split.length > 0) {
    say(`Stopping: ${split.join(', ')} exist in only some of ${environments.join(' + ')}.`);
    say('Fix that in the Vercel dashboard first so dev and preview share the same keys.');
    process.exitCode = 1;
    return;
  }

  // A name counts as existing if it is set in any target; --force is decided per target below.
  const existing = existingAcross(lists, environments);
  const plan = planVariables(existing, group, { rotateSessionSecrets });

  const values = new Map<string, string>();
  // The reminder key pair, made once when either half is needed. Never shown.
  let vapid: { publicKey: string; privateKey: string } | undefined;
  for (const item of plan) {
    if (item.action === 'keep') continue;
    if (item.action === 'ask' && !(await confirm(`${item.name} is already set. Replace it?`))) {
      continue;
    }
    if (item.source === 'generated' && item.name === 'VAPID_PUBLIC_KEY') {
      vapid ??= webpush.generateVAPIDKeys();
      values.set(item.name, vapid.publicKey);
    } else if (item.source === 'generated' && item.name === 'VAPID_PRIVATE_KEY') {
      vapid ??= webpush.generateVAPIDKeys();
      values.set(item.name, vapid.privateKey);
    } else if (item.source === 'generated') values.set(item.name, generateKey());
    else if (item.source === 'fixed' && item.value !== undefined) values.set(item.name, item.value);
    else {
      const value = await promptValue(item, group);
      if (value) values.set(item.name, value);
    }
  }

  if (values.size === 0) {
    say('Nothing to change.');
    return;
  }
  say(`\nWill write: ${[...values.keys()].join(', ')}`);
  say(`To: ${environments.join(' + ')}`);
  if (!(await confirm('Go ahead?'))) {
    say('Cancelled. Nothing was written.');
    return;
  }

  // Save new encryption keys BEFORE writing anything: once stored as sensitive they can't be read
  // back, and a failed write later must not leave keys nobody has a copy of.
  const newKeys = (['DATA_KEY_V1', 'ID_HMAC_KEY'] as const).filter((k) => values.has(k));
  if (newKeys.length > 0) {
    say(
      '\nNew encryption keys will be created. Without them, the database and backups cannot be read.',
    );
    if (group === 'production')
      say('Vercel stores them as sensitive; they cannot be read back later.');
    if (await confirm('Show them now so you can save them in your password manager?')) {
      for (const k of newKeys) say(`${k}=${values.get(k) ?? ''}`);
      say('Clear your terminal after saving them.');
    }
    if (!(await confirm('Continue and write them to Vercel?'))) {
      say('Cancelled. Nothing was written.');
      return;
    }
  }

  // Plan order puts the encryption keys first.
  for (const [name, value] of values) {
    for (const target of targets) {
      const addArgs = ['env', 'add', name, '-e', target.environment, '--yes'];
      addArgs.push(target.sensitive ? '--sensitive' : '--no-sensitive');
      if (lists.get(target.environment)?.has(name)) addArgs.push('--force');
      const result = await vercel(addArgs, value);
      if (result.code !== 0) {
        throw new Error(
          `Failed to set ${name} in ${target.environment}. Variables before it were written; ` +
            'fix the problem and run the script again (it keeps what is already set).',
        );
      }
      say(`  set ${name} in ${target.environment}`);
    }
  }
  say('\nDone. Redeploy for the new values to take effect.');
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'Setup failed.'}\n`);
  process.exitCode = 1;
});
