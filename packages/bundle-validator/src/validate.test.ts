import { describe, it, expect } from 'vitest';
import { validateBundle } from './validate.js';
import type { BundleSource } from './read.js';

function makeSource(files: Record<string, string>): BundleSource {
  const m = new Map<string, Buffer>();
  for (const [k, v] of Object.entries(files)) m.set(k, Buffer.from(v));
  return { files: m };
}

const baseManifest = {
  schemaVersion: 1,
  id: 'com.example.x',
  name: 'Example',
  version: '0.1.0',
  tenant: { baseUrl: 'https://example.app.heads.com', locked: false },
  auth: { methods: ['api-key'] },
  parameters: [{ name: 'date', label: 'Date', type: 'date', required: true }],
  endpoints: [
    {
      id: 'rows',
      label: 'Rows',
      path: '/api/v1/rows~where(date={date})',
      requires: ['date'],
      outputs: [{ format: 'csv', filename: 'rows.csv' }],
    },
  ],
};

describe('validateBundle', () => {
  it('reports missing manifest', () => {
    const res = validateBundle(makeSource({}));
    expect(res.ok).toBe(false);
    expect(res.issues[0]?.message).toMatch(/missing manifest/);
  });

  it('reports invalid JSON manifest', () => {
    const res = validateBundle(makeSource({ 'manifest.json': '{ not json' }));
    expect(res.ok).toBe(false);
    expect(res.issues[0]?.message).toMatch(/invalid JSON/);
  });

  it('accepts a minimal valid bundle', () => {
    const res = validateBundle(makeSource({ 'manifest.json': JSON.stringify(baseManifest) }));
    expect(res.ok).toBe(true);
    expect(res.issues).toHaveLength(0);
  });

  it('errors when a referenced mapped-type file is missing', () => {
    const manifest = {
      ...baseManifest,
      mappedTypes: [{ name: 'com.example.row', file: 'mapped-types/row.json', install: false }],
      endpoints: [{ ...baseManifest.endpoints[0]!, mappedType: 'com.example.row' }],
    };
    const res = validateBundle(makeSource({ 'manifest.json': JSON.stringify(manifest) }));
    expect(res.ok).toBe(false);
    expect(res.issues.some((i) => i.message.includes('not in the bundle'))).toBe(true);
  });

  it('warns when mapped-type file name does not match manifest name', () => {
    const manifest = {
      ...baseManifest,
      mappedTypes: [{ name: 'com.example.row', file: 'mapped-types/row.json', install: false }],
    };
    const mappedTypeFile = JSON.stringify({
      identifiers: { mappedTypeName: 'com.example.different' },
      active: true,
      body: { a: 'name' },
    });
    const res = validateBundle(
      makeSource({
        'manifest.json': JSON.stringify(manifest),
        'mapped-types/row.json': mappedTypeFile,
      }),
    );
    expect(res.ok).toBe(true);
    expect(
      res.issues.some((i) => i.severity === 'warning' && i.message.includes('does not match')),
    ).toBe(true);
  });

  it('errors on malformed mapped-type body', () => {
    const manifest = {
      ...baseManifest,
      mappedTypes: [{ name: 'com.example.row', file: 'mapped-types/row.json', install: false }],
    };
    const res = validateBundle(
      makeSource({
        'manifest.json': JSON.stringify(manifest),
        'mapped-types/row.json': JSON.stringify({ body: 'oops, not an object or array' }),
      }),
    );
    expect(res.ok).toBe(false);
    expect(res.issues.some((i) => i.message.includes('mapped type body is invalid'))).toBe(true);
  });

  it('warns when endpoint.mappedType is not shipped with bundle', () => {
    const manifest = {
      ...baseManifest,
      endpoints: [{ ...baseManifest.endpoints[0]!, mappedType: 'com.example.preinstalled' }],
    };
    const res = validateBundle(makeSource({ 'manifest.json': JSON.stringify(manifest) }));
    expect(res.ok).toBe(true);
    expect(res.issues.some((i) => i.message.includes('pre-installed'))).toBe(true);
  });

  it('warns about technical-looking mapped-type body keys', () => {
    const manifest = {
      ...baseManifest,
      mappedTypes: [{ name: 'com.example.row', file: 'mapped-types/row.json', install: false }],
    };
    const mappedTypeFile = JSON.stringify({
      identifiers: { mappedTypeName: 'com.example.row' },
      active: true,
      body: {
        productName: 'name',
        first_sales_price: 'prices~first/amount',
        Status: 'status',
        'Product group': 'parentGroup/name',
      },
    });
    const res = validateBundle(
      makeSource({
        'manifest.json': JSON.stringify(manifest),
        'mapped-types/row.json': mappedTypeFile,
      }),
    );
    expect(res.ok).toBe(true);
    const warnings = res.issues.filter((i) => i.severity === 'warning');
    expect(warnings.some((w) => w.message.includes('"productName"'))).toBe(true);
    expect(warnings.some((w) => w.message.includes('"first_sales_price"'))).toBe(true);
    // Clean keys should NOT produce warnings.
    expect(warnings.some((w) => w.message.includes('"Status"'))).toBe(false);
    expect(warnings.some((w) => w.message.includes('"Product group"'))).toBe(false);
  });

  it('warns when path placeholder is not in requires', () => {
    const manifest = {
      ...baseManifest,
      // Path uses {date} but requires is empty.
      endpoints: [{ ...baseManifest.endpoints[0]!, requires: [] }],
    };
    const res = validateBundle(makeSource({ 'manifest.json': JSON.stringify(manifest) }));
    expect(res.ok).toBe(true);
    expect(
      res.issues.some(
        (i) => i.severity === 'warning' && i.message.includes('not listed in endpoint.requires'),
      ),
    ).toBe(true);
  });
});
