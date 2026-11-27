import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface HeaderRule {
  source: string;
  headers: { key: string; value: string }[];
}
interface VercelConfig {
  headers: HeaderRule[];
  rewrites: { source: string; destination: string }[];
  crons?: unknown[];
}

const config = JSON.parse(
  readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'),
) as VercelConfig;

function header(name: string): string {
  const all = config.headers.find((r) => r.source === '/(.*)');
  const value = all?.headers.find((h) => h.key.toLowerCase() === name.toLowerCase())?.value;
  if (value === undefined) throw new Error(`missing header ${name}`);
  return value;
}

function directive(name: string): string[] {
  const csp = header('Content-Security-Policy');
  const found = csp
    .split(';')
    .map((d) => d.trim().split(/\s+/))
    .find(([n]) => n === name);
  if (!found) throw new Error(`missing CSP directive ${name}`);
  return found.slice(1);
}

describe('vercel.json security headers', () => {
  it('applies a CSP to every path', () => {
    expect(header('Content-Security-Policy')).toBeTruthy();
  });

  it('only runs scripts served by the app itself', () => {
    expect(directive('script-src')).toEqual(["'self'"]);
  });

  it('only talks to its own API', () => {
    expect(directive('connect-src')).toEqual(["'self'"]);
    expect(directive('default-src')).toEqual(["'self'"]);
  });

  it('locks down framing, base URI, objects and forms', () => {
    expect(directive('frame-src')).toEqual(["'none'"]);
    expect(directive('frame-ancestors')).toEqual(["'none'"]);
    expect(directive('base-uri')).toEqual(["'none'"]);
    expect(directive('object-src')).toEqual(["'none'"]);
    expect(directive('form-action')).toEqual(["'self'"]);
  });

  it('lets only the app itself provide the service worker and manifest', () => {
    expect(directive('worker-src')).toEqual(["'self'"]);
    expect(directive('manifest-src')).toEqual(["'self'"]);
  });

  it('never lets a browser keep a stale service worker', () => {
    const sw = config.headers.find((r) => r.source === '/sw.js');
    expect(sw?.headers).toContainEqual({ key: 'Cache-Control', value: 'no-cache' });
  });

  it('sends the standard hardening headers', () => {
    expect(header('Strict-Transport-Security')).toMatch(/max-age=\d{8,}/);
    expect(header('X-Content-Type-Options')).toBe('nosniff');
    expect(header('Referrer-Policy')).toBe('no-referrer');
    expect(header('X-Frame-Options')).toBe('DENY');
    expect(header('Cross-Origin-Opener-Policy')).toBe('same-origin');
    expect(header('Permissions-Policy')).toContain('camera=()');
  });

  it('serves the app for every non-API path', () => {
    expect(config.rewrites).toContainEqual({
      source: '/((?!api/).*)',
      destination: '/index.html',
    });
  });

  it('has one scheduled job: the morning reminders at 16:00 UTC (8 AM Pacific standard time)', () => {
    // Vercel Hobby runs a cron at most once a day, somewhere in the scheduled hour.
    expect(config.crons).toEqual([{ path: '/api/remind', schedule: '0 16 * * *' }]);
  });
});
