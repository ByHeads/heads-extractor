import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

export interface MockServerOptions {
  /** Bind port; 0 picks a random free port. */
  port?: number;
  /** Bind host; defaults to 127.0.0.1. */
  host?: string;
  /** API key the server expects in `X-Api-Key`. When unset, no auth check. */
  apiKey?: string;
  /** Override the default fixtures. */
  fixtures?: Partial<Fixtures>;
}

export interface MockServer {
  url: string;
  close(): Promise<void>;
  /** Bytes received by POST /api/v1/mapped-types (latest body first). */
  installedMappedTypes: unknown[];
}

interface PosTerminal {
  identifiers: { posTerminalName: string };
  associatedNode: { name: string; identifiers: { 'com.heads.seedID': string } };
  status: 'Active' | 'Inactive';
}

interface ZReportRow {
  Date: string;
  'POS terminal': string;
  Store: string;
  'Sales gross': string;
  'Sales net': string;
  'VAT total': string;
  'Receipt count': number;
  Currency: string;
}

interface CashRegisterRow {
  Date: string;
  'POS terminal': string;
  Store: string;
  'Opening float': string;
  'Expected close': string;
  'Actual close': string;
  Variance: string;
  Currency: string;
}

interface Product {
  identifiers: { 'com.heads.sku': string };
  name: string;
  status: 'Active' | 'Inactive' | 'Pending';
  parentGroup: { name: string };
  prices: Array<{ amount: string }>;
  createdBy: { identifiers: { 'com.heads.seedID': string } };
}

interface User {
  identifiers: { 'com.heads.seedID': string };
  agent: { name: string; identifiers: { 'com.heads.seedID': string } };
}

interface Fixtures {
  posTerminals: PosTerminal[];
  zReports: ZReportRow[];
  cashRegisterReports: CashRegisterRow[];
  products: Product[];
  users: User[];
}

const DEFAULT_FIXTURES: Fixtures = {
  posTerminals: [
    {
      identifiers: { posTerminalName: 'Kassa 1' },
      associatedNode: { name: 'Stockholm', identifiers: { 'com.heads.seedID': 'store-sthlm' } },
      status: 'Active',
    },
    {
      identifiers: { posTerminalName: 'Kassa 2' },
      associatedNode: { name: 'Stockholm', identifiers: { 'com.heads.seedID': 'store-sthlm' } },
      status: 'Active',
    },
    {
      identifiers: { posTerminalName: 'Kassa 1' },
      associatedNode: { name: 'Gothenburg', identifiers: { 'com.heads.seedID': 'store-gbg' } },
      status: 'Active',
    },
    {
      identifiers: { posTerminalName: 'Bakroom' },
      associatedNode: { name: 'Gothenburg', identifiers: { 'com.heads.seedID': 'store-gbg' } },
      status: 'Inactive',
    },
  ],
  zReports: [
    {
      Date: '2026-01-15',
      'POS terminal': 'Kassa 1',
      Store: 'Stockholm',
      'Sales gross': '15500.00',
      'Sales net': '12400.00',
      'VAT total': '3100.00',
      'Receipt count': 142,
      Currency: 'SEK',
    },
    {
      Date: '2026-01-15',
      'POS terminal': 'Kassa 2',
      Store: 'Stockholm',
      'Sales gross': '4000.00',
      'Sales net': '3200.00',
      'VAT total': '800.00',
      'Receipt count': 38,
      Currency: 'SEK',
    },
  ],
  cashRegisterReports: [
    {
      Date: '2026-01-15',
      'POS terminal': 'Kassa 1',
      Store: 'Stockholm',
      'Opening float': '500.00',
      'Expected close': '2900.00',
      'Actual close': '2895.00',
      Variance: '-5.00',
      Currency: 'SEK',
    },
  ],
  products: [
    {
      identifiers: { 'com.heads.sku': 'PROD-001' },
      name: 'Espresso Beans 250g',
      status: 'Active',
      parentGroup: { name: 'Beverages' },
      prices: [{ amount: '149.00' }, { amount: '129.00' }],
      createdBy: { identifiers: { 'com.heads.seedID': 'admin' } },
    },
    {
      identifiers: { 'com.heads.sku': 'PROD-002' },
      name: 'Filter Papers v60',
      status: 'Active',
      parentGroup: { name: 'Accessories' },
      prices: [{ amount: '49.00' }],
      createdBy: { identifiers: { 'com.heads.seedID': 'admin' } },
    },
    {
      identifiers: { 'com.heads.sku': 'PROD-003' },
      name: 'Discontinued Mug',
      status: 'Inactive',
      parentGroup: { name: 'Merch' },
      prices: [{ amount: '99.00' }],
      createdBy: { identifiers: { 'com.heads.seedID': 'sara' } },
    },
  ],
  users: [
    {
      identifiers: { 'com.heads.seedID': 'admin' },
      agent: { name: 'Anna Andersson', identifiers: { 'com.heads.seedID': 'admin' } },
    },
    {
      identifiers: { 'com.heads.seedID': 'sara' },
      agent: { name: 'Sara Sørensen', identifiers: { 'com.heads.seedID': 'sara' } },
    },
  ],
};

/**
 * Spin up a minimal CommerceOS-shaped HTTP server. Routes are matched on
 * the path prefix (operators after `~` are ignored), and content
 * negotiation between JSON and NDJSON is honored.
 */
export async function startMockServer(opts: MockServerOptions = {}): Promise<MockServer> {
  const fixtures: Fixtures = { ...DEFAULT_FIXTURES, ...opts.fixtures };
  const installedMappedTypes: unknown[] = [];

  const server: Server = createServer((req, res) => {
    void handle(req, res, fixtures, opts.apiKey, installedMappedTypes).catch(() => {
      respond(res, 500, 'application/json', JSON.stringify({ code: 'InternalError' }));
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 0, opts.host ?? '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address() as AddressInfo;
  const url = `http://${addr.address}:${addr.port}`;

  return {
    url,
    close: () => new Promise<void>((r) => server.close(() => r())),
    installedMappedTypes,
  };
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  fixtures: Fixtures,
  apiKey: string | undefined,
  installedMappedTypes: unknown[],
): Promise<void> {
  if (apiKey) {
    const got = req.headers['x-api-key'];
    if (got !== apiKey) {
      return respond(
        res,
        401,
        'application/json',
        JSON.stringify({ code: 'Unauthorized', message: 'invalid X-Api-Key' }),
      );
    }
  }

  const url = new URL(req.url ?? '/', 'http://placeholder');
  const pathOnly = url.pathname.split('~')[0]!;
  const accept = String(req.headers['accept'] ?? '');
  const method = req.method ?? 'GET';

  if (method === 'GET' && pathOnly === '/api/v1/void') {
    return respond(res, 200, 'application/json', '{}');
  }

  if (method === 'GET' && pathOnly === '/api/v1/pos-terminals') {
    return respondCollection(res, fixtures.posTerminals, accept);
  }

  if (method === 'GET' && pathOnly === '/api/v1/z-reports') {
    return respondCollection(res, fixtures.zReports, accept);
  }

  if (method === 'GET' && pathOnly === '/api/v1/cash-register-reports') {
    return respondCollection(res, fixtures.cashRegisterReports, accept);
  }

  if (method === 'GET' && pathOnly === '/api/v1/products') {
    // The mock pretends `~map(com.heads.product-row)` has been applied —
    // it emits the four flat fields the example bundle expects, so a CSV
    // request returns the bundle's column shape.
    const flat = fixtures.products.map((p) => ({
      name: p.name,
      price: p.prices[0]?.amount ?? '',
      productGroup: p.parentGroup.name,
      active: p.status,
    }));
    return respondCollection(res, flat, accept);
  }

  if (method === 'GET' && pathOnly === '/api/v1/users') {
    return respondCollection(res, fixtures.users, accept);
  }

  if ((method === 'PUT' || method === 'POST') && pathOnly === '/api/v1/mapped-types') {
    // PUT is the canonical upsert (idempotent, body = array of mapped types).
    // POST is kept as a no-op-equivalent alias for older callers.
    const body = await readBody(req);
    try {
      const parsed = JSON.parse(body);
      if (Array.isArray(parsed)) {
        for (const mt of parsed) installedMappedTypes.push(mt);
      } else {
        installedMappedTypes.push(parsed);
      }
    } catch {
      installedMappedTypes.push(body);
    }
    return respond(res, 200, 'application/json', JSON.stringify({ ok: true }));
  }

  return respond(
    res,
    404,
    'application/json',
    JSON.stringify({ code: 'NotFound', message: `no route ${method} ${pathOnly}` }),
  );
}

function respondCollection(res: ServerResponse, records: unknown[], accept: string): void {
  if (accept.includes('application/x-ndjson')) {
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    for (const r of records) res.write(JSON.stringify(r) + '\n');
    res.end();
    return;
  }
  if (accept.includes('text/csv')) {
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8' });
    res.end(recordsToCsv(records));
    return;
  }
  respond(res, 200, 'application/json', JSON.stringify(records));
}

/**
 * Flatten the first record's keys into a header row and emit each record as
 * an RFC 4180-ish row. Only used for the mock — production CommerceOS handles
 * CSV serialization on the tenant.
 */
function recordsToCsv(records: unknown[]): string {
  if (records.length === 0) return '';
  const columns = new Set<string>();
  for (const r of records) {
    if (r && typeof r === 'object') {
      for (const k of Object.keys(r as Record<string, unknown>)) columns.add(k);
    }
  }
  const cols = [...columns];
  const escape = (v: unknown): string => {
    const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.map(escape).join(',')];
  for (const r of records) {
    const row = r as Record<string, unknown>;
    lines.push(cols.map((c) => escape(row[c])).join(','));
  }
  return lines.join('\n') + '\n';
}

function respond(res: ServerResponse, status: number, contentType: string, body: string): void {
  res.writeHead(status, { 'content-type': contentType });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf-8');
}
