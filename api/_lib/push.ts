/**
 * Workout reminders (spec part 7): phones signing up for one person's reminders, and the morning
 * run that sends each person today's planned day. Sending is injected so tests never reach a
 * push service; production uses web-push with the VAPID keys from the environment.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import webpush from 'web-push';
import { z } from 'zod';
import { recordIdSchema } from '../../src/lib/commonSchemas.js';
import { addMonths, monthOf, todayIn } from '../../src/lib/dates.js';
import { reminderFor } from '../../src/lib/reminders.js';
import {
  athleteSchema,
  blockSchema,
  exerciseSchema,
  pushRecordSchema,
  pushSubscriptionSchema,
  sessionSchema,
  type Exercise,
  type PushSubscriptionData,
} from '../../src/lib/schemas.js';
import { EditError } from './edits.js';
import type { RecordStore } from './store.js';

/** A phone's record id: a hash of its push address, so signing up twice replaces, never adds. */
export function pushId(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('base64url');
}

export const pushOnBodySchema = z.strictObject({
  athleteId: recordIdSchema,
  subscription: pushSubscriptionSchema,
});
export const pushOffBodySchema = z.strictObject({
  endpoint: pushSubscriptionSchema.shape.endpoint,
});

/** This phone now gets this person's reminders (one person per phone). */
export async function subscribePush(
  store: RecordStore,
  body: z.infer<typeof pushOnBodySchema>,
  now: Date,
): Promise<void> {
  const athlete = await store.get('athlete', body.athleteId, athleteSchema);
  if (!athlete) throw new EditError(422, 'That athlete does not exist.');
  await store.put('push', {
    id: pushId(body.subscription.endpoint),
    data: pushRecordSchema.parse({
      athleteId: body.athleteId,
      subscription: body.subscription,
      createdAt: now.toISOString(),
    }),
  });
}

export async function unsubscribePush(
  store: RecordStore,
  body: z.infer<typeof pushOffBodySchema>,
): Promise<void> {
  await store.delete('push', [pushId(body.endpoint)]);
}

/** ok: delivered to the push service; gone: the phone unsubscribed (drop it); failed: try tomorrow. */
export type SendResult = 'ok' | 'gone' | 'failed';
export type Sender = (subscription: PushSubscriptionData, payload: string) => Promise<SendResult>;

/** The real sender. `subject` is the app's https origin (no personal contact details). */
export function webPushSender(
  keys: { publicKey: string; privateKey: string },
  subject: string,
): Sender {
  return async (subscription, payload) => {
    try {
      await webpush.sendNotification(subscription, payload, {
        vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
        // A reminder that arrives after lunch is no use.
        TTL: 4 * 60 * 60,
        // Short, and sends run side by side: one slow push service can't stall the whole run.
        timeout: 5_000,
      });
      return 'ok';
    } catch (error) {
      const status = (error as { statusCode?: unknown }).statusCode;
      return status === 404 || status === 410 ? 'gone' : 'failed';
    }
  };
}

/** Bearer token check against the cron secret, in constant time. */
export function cronAuthorized(req: Request, secret: string): boolean {
  const header = req.headers.get('authorization') ?? '';
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

export interface RemindResult {
  /** People with reminders on and something planned today. */
  people: number;
  sent: number;
  gone: number;
  failed: number;
}

/** The morning run: today's reminder to every phone of every person who has them on. */
export async function sendReminders(
  store: RecordStore,
  now: Date,
  send: Sender,
): Promise<RemindResult> {
  const today = todayIn(now);
  const month = monthOf(today);
  const [athletes, exercises, blocks, phones, sessions] = await Promise.all([
    store.list('athlete', athleteSchema),
    store.list('exercise', exerciseSchema),
    store.list('block', blockSchema),
    store.list('push', pushRecordSchema),
    store.list('session', sessionSchema, { months: [addMonths(month, -1), month] }),
  ]);
  const names = new Map<string, Exercise>(exercises.map((e) => [e.id, e.data]));
  const result: RemindResult = { people: 0, sent: 0, gone: 0, failed: 0 };
  for (const athlete of athletes) {
    if (!athlete.data.reminders || athlete.data.archived) continue;
    const reminder = reminderFor(blocks, sessions, names, athlete.id, today, athlete.data.unit);
    if (!reminder) continue;
    result.people += 1;
    const payload = JSON.stringify(reminder);
    const mine = phones.filter((p) => p.data.athleteId === athlete.id);
    const outcomes = await Promise.all(mine.map((p) => send(p.data.subscription, payload)));
    const gone = mine.filter((_, i) => outcomes[i] === 'gone').map((p) => p.id);
    result.sent += outcomes.filter((o) => o === 'ok').length;
    result.failed += outcomes.filter((o) => o === 'failed').length;
    result.gone += gone.length;
    if (gone.length) await store.delete('push', gone);
  }
  return result;
}
