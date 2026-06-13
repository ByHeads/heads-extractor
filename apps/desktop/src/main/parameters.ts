import type { IpcMain } from 'electron';
import { CommerceOsClient } from '@heads-extractor/api-client';
import { IpcChannel } from '../shared/ipc.js';
import { listInstalledBundles } from './bundles.js';
import { loadCredentials } from './credentials.js';
import { resolveTenantBaseUrl } from './tenant.js';

interface ParameterOption {
  value: string;
  label: string;
  group?: string;
}

interface CacheEntry {
  expiresAt: number;
  value: ParameterOption[];
}

const cache = new Map<string, CacheEntry>();

function readByExpr(record: unknown, expr: string): string {
  // Very small dot-path evaluator. For deeper transforms users should rely on
  // a mapped type referenced via the API; this is just sugar for value/label.
  const parts = expr.split('/').filter((p) => p.length > 0);
  let cur: unknown = record;
  for (const part of parts) {
    if (cur && typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return '';
    }
  }
  if (cur == null) return '';
  return String(cur);
}

function navigate(value: unknown, expr: string | undefined): unknown {
  if (!expr) return value;
  const parts = expr.split('/').filter((p) => p.length > 0);
  let cur: unknown = value;
  for (const part of parts) {
    if (cur && typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

async function fetchOptions(bundleId: string, parameterName: string): Promise<ParameterOption[]> {
  const cacheKey = `${bundleId}:${parameterName}`;
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.value;

  const bundles = await listInstalledBundles();
  const bundle = bundles.find((b) => b.id === bundleId);
  if (!bundle) throw new Error(`bundle not installed: ${bundleId}`);

  const param = bundle.manifest.parameters.find((p) => p.name === parameterName);
  if (!param) throw new Error(`parameter not found: ${parameterName}`);
  if (param.type !== 'apiFetched') {
    throw new Error(`parameter "${parameterName}" is not apiFetched`);
  }

  const creds = await loadCredentials(bundleId);
  if (!creds) throw new Error('credentials not set for this bundle');

  const client = new CommerceOsClient({
    baseUrl: await resolveTenantBaseUrl(bundle),
    credentials: creds,
  });

  const response = await client.getJson<unknown>({
    path: param.request.path,
    query: param.request.query,
    headers: param.request.headers,
  });

  const records = navigate(response, param.recordsExpr);
  if (!Array.isArray(records)) {
    const where = param.recordsExpr ? ` at "${param.recordsExpr}"` : '';
    throw new Error(`expected array response${where} for parameter "${parameterName}"`);
  }

  // Records that don't resolve a value or a label produce blank dropdown
  // rows — filter them out so the user only sees pickable options. We also
  // de-duplicate on `value` since some endpoints return the same agent
  // through multiple users.
  const seen = new Set<string>();
  const options: ParameterOption[] = [];
  for (const r of records) {
    const value = readByExpr(r, param.valueExpr);
    const label = readByExpr(r, param.labelExpr);
    if (!value || !label) continue;
    if (seen.has(value)) continue;
    seen.add(value);
    const group = param.groupExpr ? readByExpr(r, param.groupExpr) : undefined;
    options.push({ value, label, ...(group ? { group } : {}) });
  }
  // Group label primary, item label secondary — keeps each group's items
  // alphabetized while group sections stay together.
  options.sort((a, b) => {
    const ga = a.group ?? '';
    const gb = b.group ?? '';
    if (ga !== gb) return ga.localeCompare(gb);
    return a.label.localeCompare(b.label);
  });

  const ttl = param.cacheTtlSeconds ?? 300;
  cache.set(cacheKey, { expiresAt: Date.now() + ttl * 1000, value: options });
  return options;
}

export function registerParameterHandlers(ipc: IpcMain): void {
  ipc.handle(IpcChannel.ParametersFetchOptions, (_e, bundleId: string, parameterName: string) =>
    fetchOptions(bundleId, parameterName),
  );
}
