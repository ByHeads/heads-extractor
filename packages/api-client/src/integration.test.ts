import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMockServer, type MockServer } from '@heads-extractor/mock-server';
import { CommerceOsClient } from './client.js';
import { AuthError } from './errors.js';

let mock: MockServer;

beforeEach(async () => {
  mock = await startMockServer({ apiKey: 'k' });
});

afterEach(async () => {
  await mock.close();
});

describe('CommerceOsClient ↔ mock CommerceOS', () => {
  it('ping succeeds against /api/v1/void with the right API key', async () => {
    const client = new CommerceOsClient({
      baseUrl: mock.url,
      credentials: { kind: 'api-key', apiKey: 'k' },
    });
    await expect(client.ping()).resolves.toBeUndefined();
  });

  it('ping throws AuthError with a wrong API key', async () => {
    const client = new CommerceOsClient({
      baseUrl: mock.url,
      credentials: { kind: 'api-key', apiKey: 'wrong' },
    });
    await expect(client.ping()).rejects.toBeInstanceOf(AuthError);
  });

  it('getJson returns the pos-terminals collection', async () => {
    const client = new CommerceOsClient({
      baseUrl: mock.url,
      credentials: { kind: 'api-key', apiKey: 'k' },
    });
    const list = await client.getJson<Array<{ name: string }>>({
      path: '/api/v1/pos-terminals~select(identifiers,name)',
    });
    expect(Array.isArray(list)).toBe(true);
    expect(list.length).toBeGreaterThan(0);
  });

  it('streamNdjson yields the z-reports rows', async () => {
    const client = new CommerceOsClient({
      baseUrl: mock.url,
      credentials: { kind: 'api-key', apiKey: 'k' },
    });
    const out: unknown[] = [];
    for await (const r of client.streamNdjson({
      path: '/api/v1/z-reports~where(timestamp>=2026-01-01)',
    })) {
      out.push(r);
    }
    expect(out.length).toBeGreaterThan(0);
    expect(out[0]).toHaveProperty('POS terminal');
  });

  it('getJsonIfExists returns undefined for unknown mapped types', async () => {
    const client = new CommerceOsClient({
      baseUrl: mock.url,
      credentials: { kind: 'api-key', apiKey: 'k' },
    });
    const r = await client.getJsonIfExists({
      path: '/api/v1/mapped-types/mappedTypeName=com.example.unknown',
    });
    expect(r).toBeUndefined();
  });

  it('postJson installs a mapped type on the mock', async () => {
    const client = new CommerceOsClient({
      baseUrl: mock.url,
      credentials: { kind: 'api-key', apiKey: 'k' },
    });
    const body = { identifiers: { mappedTypeName: 'com.example.x' }, body: { x: 'name' } };
    await client.postJson({ path: '/api/v1/mapped-types', body });
    expect(mock.installedMappedTypes).toHaveLength(1);
    expect(mock.installedMappedTypes[0]).toMatchObject(body);
  });
});
