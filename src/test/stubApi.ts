/**
 * A stubbed fetch for screen tests: a signed-in session, the given base data (and sessions and daily logs), and a
 * log of calls. Saves land in the stub's own copy of the base, so the reload after a save sees
 * them, as it would against the real API.
 */
import { vi } from 'vitest';

export interface Call {
  path: string;
  body: unknown;
}

interface Rec {
  id: string;
  data: unknown;
}

export function stubApi(
  initial: Record<string, unknown>,
  sessions: Rec[] = [],
  days: Rec[] = [],
  reports: Rec[] = [],
  /** Simulate another phone: on the first save, change the stored base and refuse with 409. */
  changedElsewhere?: (base: Record<string, unknown>) => void,
) {
  let conflictPending = changedElsewhere !== undefined;
  const calls: Call[] = [];
  const base = structuredClone(initial);
  const remember = (body: unknown) => {
    const { kind, id } = body as { kind: string; id?: string };
    let { data } = body as { data: unknown };
    // Sessions are served by their own route, like the server's.
    const list = kind === 'session' ? sessions : base[`${kind}s`];
    if (!Array.isArray(list)) return;
    const records = list as Rec[];
    // The server stamps when a session was first saved.
    if (kind === 'session') data = { createdAt: '2026-01-01T00:00:00.000Z', ...(data as object) };
    const at = records.findIndex((r) => r.id === id);
    if (at >= 0) records[at] = { id: id ?? 'new-id', data };
    else records.push({ id: id ?? 'new-id', data });
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((path: string, init?: RequestInit) => {
      const raw = init?.body;
      const sent = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : null;
      calls.push({ path, body: sent });
      const p = path.split('?')[0];
      if (p === '/api/edit/save' && conflictPending && changedElsewhere) {
        conflictPending = false;
        changedElsewhere(base);
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'This was changed somewhere else.' }), {
            status: 409,
          }),
        );
      }
      if (p === '/api/edit/save') remember(sent);
      if (p === '/api/edit/merge-exercise') {
        const { from } = sent as { from: string };
        base['exercises'] = (base['exercises'] as Rec[]).filter((e) => e.id !== from);
      }
      const body =
        p === '/api/auth/session'
          ? { authenticated: true }
          : p === '/api/data/base'
            ? base
            : p === '/api/data/sessions'
              ? { records: sessions }
              : p === '/api/data/days'
                ? { records: days }
                : p === '/api/data/reports'
                  ? { records: reports }
                  : p === '/api/edit/report'
                    ? { id: 'r-new', unverified: ['410'] }
                    : p === '/api/edit/review'
                      ? { ok: true }
                      : p === '/api/edit/merge-exercise'
                        ? { sessions: 3, blocks: 1 }
                        : p === '/api/edit/save'
                          ? { id: 'new-id' }
                          : p === '/api/edit/day' || p === '/api/edit/delete'
                            ? { day: {}, ok: true }
                            : null;
      return Promise.resolve(
        new Response(JSON.stringify(body ?? { error: 'Not found' }), { status: body ? 200 : 404 }),
      );
    }),
  );
  return calls;
}
