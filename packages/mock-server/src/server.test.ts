import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMockServer, type MockServer } from './server.js';

let mock: MockServer;

beforeEach(async () => {
  mock = await startMockServer();
});

afterEach(async () => {
  await mock.close();
});

describe('mock CommerceOS server', () => {
  it('responds 200 to /api/v1/void', async () => {
    const res = await fetch(`${mock.url}/api/v1/void`);
    expect(res.status).toBe(200);
  });

  it('returns pos terminals with their associated store node', async () => {
    const res = await fetch(`${mock.url}/api/v1/pos-terminals~with(associatedNode)`);
    expect(res.ok).toBe(true);
    const body = (await res.json()) as Array<{
      identifiers: { posTerminalName: string };
      associatedNode: { name: string };
    }>;
    expect(body.length).toBeGreaterThan(0);
    expect(body[0]!.identifiers.posTerminalName).toBeTypeOf('string');
    expect(body[0]!.associatedNode.name).toBeTypeOf('string');
  });

  it('returns z-reports as NDJSON when Accept is application/x-ndjson', async () => {
    const res = await fetch(`${mock.url}/api/v1/z-reports~where(timestamp>=2026-01-01)`, {
      headers: { Accept: 'application/x-ndjson' },
    });
    expect(res.headers.get('content-type')).toBe('application/x-ndjson');
    const text = await res.text();
    const lines = text.trim().split('\n');
    for (const line of lines) {
      const parsed = JSON.parse(line);
      expect(parsed).toHaveProperty('POS terminal');
    }
  });

  it('GET /api/v1/mapped-types/mappedTypeName=X returns 404', async () => {
    const res = await fetch(`${mock.url}/api/v1/mapped-types/mappedTypeName=com.example.x`);
    expect(res.status).toBe(404);
  });

  it('PUT /api/v1/mapped-types unwraps an array body and records each entry', async () => {
    const items = [
      { identifiers: { mappedTypeName: 'com.example.a' }, body: { a: 'b' } },
      { identifiers: { mappedTypeName: 'com.example.b' }, body: { c: 'd' } },
    ];
    const res = await fetch(`${mock.url}/api/v1/mapped-types`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(items),
    });
    expect(res.ok).toBe(true);
    expect(mock.installedMappedTypes).toHaveLength(2);
    expect(mock.installedMappedTypes[0]).toMatchObject(items[0]!);
    expect(mock.installedMappedTypes[1]).toMatchObject(items[1]!);
  });

  it('rejects requests with wrong API key when one is configured', async () => {
    await mock.close();
    mock = await startMockServer({ apiKey: 'correct-key' });
    const bad = await fetch(`${mock.url}/api/v1/void`, { headers: { 'x-api-key': 'wrong' } });
    expect(bad.status).toBe(401);
    const good = await fetch(`${mock.url}/api/v1/void`, {
      headers: { 'x-api-key': 'correct-key' },
    });
    expect(good.status).toBe(200);
  });

  it('returns products as CSV when Accept is text/csv', async () => {
    const res = await fetch(
      `${mock.url}/api/v1/products~where(status=Active)~map(com.heads.product-row)`,
      { headers: { Accept: 'text/csv' } },
    );
    expect(res.ok).toBe(true);
    expect(res.headers.get('content-type')).toMatch(/text\/csv/);
    const text = await res.text();
    const lines = text.trim().split('\n');
    expect(lines[0]).toBe('name,price,productGroup,active');
    expect(lines.length).toBeGreaterThan(1);
  });

  it('returns users with linked agent for the createdBy picker', async () => {
    const res = await fetch(`${mock.url}/api/v1/users~with(agent)`);
    expect(res.ok).toBe(true);
    const body = (await res.json()) as Array<{ agent: { name: string } }>;
    expect(body.length).toBeGreaterThan(0);
    expect(body[0]!.agent.name).toBeTypeOf('string');
  });
});
