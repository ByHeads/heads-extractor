import { describe, it, expect } from 'vitest';
import { parseManifest, type BundleManifest } from './manifest.js';

function makeValid(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: 'com.example.z-reports',
    name: 'Z-Reports',
    version: '0.1.0',
    tenant: { baseUrl: 'https://example.app.heads.com', locked: false },
    auth: { methods: ['api-key'], scopes: ['retail:read'] },
    parameters: [{ name: 'date', label: 'Date', type: 'date', required: true }],
    mappedTypes: [{ name: 'com.example.z-report-row', file: 'mapped-types/z-report-row.json' }],
    endpoints: [
      {
        id: 'z-reports',
        label: 'Z-Reports',
        path: '/api/v1/z-reports~where(date={date})',
        mappedType: 'com.example.z-report-row',
        requires: ['date'],
        outputs: [{ format: 'csv', filename: 'z-reports-{date}.csv' }],
      },
    ],
  };
}

describe('parseManifest', () => {
  it('accepts a minimal valid manifest', () => {
    const parsed: BundleManifest = parseManifest(makeValid());
    expect(parsed.id).toBe('com.example.z-reports');
    expect(parsed.endpoints).toHaveLength(1);
  });

  it('rejects endpoint.requires that references undeclared parameter', () => {
    const bad = makeValid();
    (bad.endpoints as Array<Record<string, unknown>>)[0]!.requires = ['posTerminal'];
    expect(() => parseManifest(bad)).toThrow(/posTerminal/);
  });

  it('rejects path placeholders that are not declared parameters', () => {
    const bad = makeValid();
    (bad.endpoints as Array<Record<string, unknown>>)[0]!.path =
      '/api/v1/z-reports~where(date={notDeclared})';
    expect(() => parseManifest(bad)).toThrow(/notDeclared/);
  });

  it('rejects invalid SemVer', () => {
    const bad = makeValid();
    bad.version = 'banana';
    expect(() => parseManifest(bad)).toThrow();
  });

  it('accepts a boolean parameter with trueValue/falseValue defaults', () => {
    const m = makeValid();
    (m.parameters as Array<Record<string, unknown>>).push({
      name: 'includeInactive',
      label: 'Include inactive',
      type: 'boolean',
    });
    const parsed = parseManifest(m);
    const p = parsed.parameters.find((x) => x.name === 'includeInactive');
    expect(p?.type).toBe('boolean');
    if (p?.type === 'boolean') {
      expect(p.default).toBe(false);
      expect(p.trueValue).toBe('true');
      expect(p.falseValue).toBe('false');
    }
  });

  it('rejects csv fetchFormat paired with ndjson output', () => {
    const m = makeValid();
    (m.endpoints as Array<Record<string, unknown>>)[0]!.fetchFormat = 'csv';
    (m.endpoints as Array<Record<string, unknown>>)[0]!.outputs = [
      { format: 'ndjson', filename: 'out.ndjson' },
    ];
    expect(() => parseManifest(m)).toThrow(/csv/);
  });

  it('accepts csv fetchFormat with xlsx output', () => {
    const m = makeValid();
    (m.endpoints as Array<Record<string, unknown>>)[0]!.fetchFormat = 'csv';
    (m.endpoints as Array<Record<string, unknown>>)[0]!.outputs = [
      { format: 'xlsx', filename: 'out.xlsx' },
    ];
    expect(() => parseManifest(m)).not.toThrow();
  });

  it('accepts a workbook referencing the existing endpoint', () => {
    const m = makeValid();
    m.workbooks = [
      {
        filename: 'overview.xlsx',
        sheets: [{ endpoint: 'z-reports', name: 'Reports' }],
      },
    ];
    const parsed = parseManifest(m);
    expect(parsed.workbooks).toHaveLength(1);
    expect(parsed.workbooks[0]!.sheets[0]!.endpoint).toBe('z-reports');
  });

  it('rejects a workbook sheet that references an unknown endpoint', () => {
    const m = makeValid();
    m.workbooks = [
      {
        filename: 'overview.xlsx',
        sheets: [{ endpoint: 'does-not-exist' }],
      },
    ];
    expect(() => parseManifest(m)).toThrow(/does-not-exist/);
  });

  it('rejects two workbook sheets that resolve to the same sheet name', () => {
    const m = makeValid();
    m.workbooks = [
      {
        filename: 'overview.xlsx',
        sheets: [
          { endpoint: 'z-reports', name: 'Same' },
          { endpoint: 'z-reports', name: 'Same' },
        ],
      },
    ];
    expect(() => parseManifest(m)).toThrow(/duplicate sheet name/);
  });

  it('allows an endpoint with empty outputs when a workbook consumes it', () => {
    const m = makeValid();
    (m.endpoints as Array<Record<string, unknown>>)[0]!.outputs = [];
    m.workbooks = [
      {
        filename: 'overview.xlsx',
        sheets: [{ endpoint: 'z-reports' }],
      },
    ];
    expect(() => parseManifest(m)).not.toThrow();
  });

  it('rejects an endpoint with no outputs and no workbook consumer', () => {
    const m = makeValid();
    (m.endpoints as Array<Record<string, unknown>>)[0]!.outputs = [];
    expect(() => parseManifest(m)).toThrow(/produces no output/);
  });

  it('accepts a manifest without a tenant block (portable / standard bundle)', () => {
    const m = makeValid();
    delete m.tenant;
    const parsed = parseManifest(m);
    expect(parsed.tenant).toBeUndefined();
  });

  it('rejects workbook filename without .xlsx extension', () => {
    const m = makeValid();
    m.workbooks = [
      {
        filename: 'overview.csv',
        sheets: [{ endpoint: 'z-reports' }],
      },
    ];
    expect(() => parseManifest(m)).toThrow(/\.xlsx/);
  });
});
