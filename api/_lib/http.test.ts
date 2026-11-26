import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { parseJsonBody, setProblemSink, withErrorHandling } from './http.js';
import { MemoryProblems } from './problems.js';

const schema = z.object({ a: z.string() });

function streamed(text: string): Request {
  // A streamed body carries no Content-Length, like a chunked upload.
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
  return new Request('https://x.test/', { method: 'POST', body, duplex: 'half' });
}

describe('withErrorHandling', () => {
  it('records an unexpected error by route, method and class, never its message', async () => {
    const problems = new MemoryProblems();
    setProblemSink((p) => problems.record(p));
    try {
      const handler = withErrorHandling('edit', () => {
        throw new TypeError('secret athlete text');
      });
      const res = await handler(new Request('https://x.test/api/edit', { method: 'POST' }));
      expect(res.status).toBe(500);
      expect(problems.items).toHaveLength(1);
      expect(problems.items[0]).toMatchObject({
        route: 'edit',
        method: 'POST',
        error: 'TypeError',
      });
      expect(JSON.stringify(problems.items)).not.toContain('secret athlete text');
    } finally {
      setProblemSink(undefined);
    }
  });

  it('still answers 500 when recording the problem fails', async () => {
    setProblemSink(() => Promise.reject(new Error('db down')));
    try {
      const handler = withErrorHandling('data', () => Promise.reject(new Error('boom')));
      expect((await handler(new Request('https://x.test/api/data'))).status).toBe(500);
    } finally {
      setProblemSink(undefined);
    }
  });
});

describe('parseJsonBody', () => {
  it('parses a valid body', async () => {
    const result = await parseJsonBody(streamed('{"a":"b"}'), schema);
    expect(result).toEqual({ ok: true, data: { a: 'b' } });
  });

  it('rejects an oversized streamed body with no Content-Length', async () => {
    const result = await parseJsonBody(
      streamed(JSON.stringify({ a: 'x'.repeat(200) })),
      schema,
      64,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(413);
  });

  it('rejects invalid JSON with 422', async () => {
    const result = await parseJsonBody(streamed('{nope'), schema);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(422);
  });
});
