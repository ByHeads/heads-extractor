import { describe, it, expect, vi } from 'vitest';
import { CommerceOsClient } from './client.js';
import { ApiError, AuthError } from './errors.js';

type FakeFetch = ReturnType<typeof vi.fn> & typeof fetch;

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

function makeClient(fetchImpl: typeof fetch, retry: Partial<{ maxAttempts: number }> = {}) {
  return new CommerceOsClient({
    baseUrl: 'https://t.example.com',
    credentials: { kind: 'api-key', apiKey: 'k' },
    fetchImpl,
    retry: { ...retry, baseDelayMs: 1, maxDelayMs: 5 },
  });
}

describe('CommerceOsClient', () => {
  it('sends the API key header', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ ok: 1 })) as unknown as FakeFetch;
    const client = makeClient(fetchImpl);
    await client.getJson({ path: '/api/v1/x' });
    const [, init] = fetchImpl.mock.calls[0]!;
    const headers = init?.headers as Headers;
    expect(headers.get('X-Api-Key')).toBe('k');
  });

  it('builds the URL from base + path + query', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({})) as unknown as FakeFetch;
    const client = makeClient(fetchImpl);
    await client.getJson({ path: '/api/v1/x', query: { a: '1', b: '2' } });
    const [url] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe('https://t.example.com/api/v1/x?a=1&b=2');
  });

  it('throws AuthError on 401', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('{"code":"unauthorized","message":"bad key"}', { status: 401 }),
    ) as unknown as FakeFetch;
    const client = makeClient(fetchImpl);
    await expect(client.getJson({ path: '/api/v1/x' })).rejects.toBeInstanceOf(AuthError);
  });

  it('throws ApiError with parsed message for non-auth failures', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response('{"code":"NotFound","message":"missing"}', {
          status: 404,
          headers: { 'content-type': 'application/json' },
        }),
    ) as unknown as FakeFetch;
    const client = makeClient(fetchImpl);
    try {
      await client.getJson({ path: '/api/v1/x' });
      expect.fail('expected throw');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(404);
      expect((err as Error).message).toMatch(/NotFound: missing/);
    }
  });

  it('retries on 503 then succeeds', async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls++;
      if (calls < 3) return new Response('', { status: 503 });
      return jsonResponse({ ok: true });
    }) as unknown as FakeFetch;
    const client = makeClient(fetchImpl, { maxAttempts: 3 });
    const res = await client.getJson<{ ok: boolean }>({ path: '/api/v1/x' });
    expect(res.ok).toBe(true);
    expect(calls).toBe(3);
  });

  it('honors Retry-After header (seconds)', async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls++;
      if (calls === 1) {
        return new Response('', { status: 429, headers: { 'retry-after': '0' } });
      }
      return jsonResponse({});
    }) as unknown as FakeFetch;
    const client = makeClient(fetchImpl);
    await client.getJson({ path: '/api/v1/x' });
    expect(calls).toBe(2);
  });

  it('does not retry POST on 503', async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls++;
      return new Response('', { status: 503 });
    }) as unknown as FakeFetch;
    const client = makeClient(fetchImpl);
    await expect(client.postJson({ path: '/api/v1/x', body: { a: 1 } })).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(calls).toBe(1);
  });

  it('getJsonIfExists returns undefined on 404', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 404 })) as unknown as FakeFetch;
    const client = makeClient(fetchImpl);
    const res = await client.getJsonIfExists({ path: '/api/v1/x' });
    expect(res).toBeUndefined();
  });

  it('respects an external abort signal during retry sleep', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 503 })) as unknown as FakeFetch;
    const client = new CommerceOsClient({
      baseUrl: 'https://t.example.com',
      credentials: { kind: 'api-key', apiKey: 'k' },
      fetchImpl,
      retry: { maxAttempts: 5, baseDelayMs: 50_000, maxDelayMs: 50_000 },
    });
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 10);
    await expect(client.getJson({ path: '/api/v1/x', signal: ctrl.signal })).rejects.toThrow();
  });
});
