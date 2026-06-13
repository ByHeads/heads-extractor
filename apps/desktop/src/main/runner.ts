import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { BrowserWindow, IpcMain } from 'electron';
import { CommerceOsClient } from '@heads-extractor/api-client';
import {
  paramSubstitution,
  type BundleManifest,
  type Endpoint,
  type OutputFormat,
} from '@heads-extractor/bundle-schema';
import { IpcChannel, type RunEvent, type RunStartInput } from '../shared/ipc.js';
import { listInstalledBundles } from './bundles.js';
import { resolveTenantBaseUrl } from './tenant.js';
import { loadCredentials } from './credentials.js';
import { composeWorkbook, csvToXlsx, type SheetSource } from './excel.js';
import { openRunLog, type RunLog } from './run-log.js';

const active = new Map<string, AbortController>();

function newRunId(): string {
  // Avoid Date.now / Math.random restrictions in tooling sandbox by using
  // performance.now in main (Electron exposes it) and a counter.
  counter++;
  return `run_${performance.now().toFixed(0)}_${counter}`;
}
let counter = 0;

function interpolate(template: string, params: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (_m, key: string) => {
    const v = params[key];
    if (v == null) return '';
    return v;
  });
}

/**
 * Resolve raw parameter values (e.g. `true`/`false` for booleans, `Date`
 * strings, picker values) to the string each one should substitute as in
 * `{name}` placeholders. This is the only place where parameter semantics
 * intersect path/filename templating — keep it declarative.
 */
function resolveParams(
  raw: Record<string, unknown>,
  manifest: BundleManifest,
): Record<string, string> {
  const out: Record<string, string> = {};
  const declared = new Map(manifest.parameters.map((p) => [p.name, p]));

  for (const p of manifest.parameters) {
    const v = raw[p.name];
    if (p.type === 'dateRange') {
      // Date ranges fan out into two underscored placeholders so paths can
      // reference each bound independently: {dateRange_from}, {dateRange_to}.
      const obj = (v && typeof v === 'object' ? v : {}) as { from?: string; to?: string };
      out[`${p.name}_from`] = obj.from ?? p.defaultFrom ?? '';
      out[`${p.name}_to`] = obj.to ?? p.defaultTo ?? '';
      continue;
    }
    if (p.type === 'boolean') {
      out[p.name] = paramSubstitution(p, v ?? p.default);
      continue;
    }
    out[p.name] = paramSubstitution(p, v);
  }

  // Forward any raw entries not declared in the manifest as-is — keeps the
  // synthetic `{endpointId}` token working for filename interpolation.
  for (const [k, v] of Object.entries(raw)) {
    if (!declared.has(k) && !(k in out)) out[k] = v == null ? '' : String(v);
  }
  return out;
}

/**
 * Apply endpoint.mappedType by appending `~map(<name>)` to the resolved
 * path when it is not already present. Bundle authors can either embed
 * `~map(...)` directly in `path` for finer control (e.g. before `~take`)
 * or declare `mappedType` and let the runner append it as the last
 * operator. We treat the substring `~map(` as already-applied to avoid
 * double-mapping.
 */
function applyMappedType(resolvedPath: string, mappedType: string | undefined): string {
  if (!mappedType) return resolvedPath;
  if (resolvedPath.includes('~map(')) return resolvedPath;
  return `${resolvedPath}~map(${mappedType})`;
}

function emit(window: BrowserWindow | null, event: RunEvent, runLog?: RunLog): void {
  window?.webContents.send(IpcChannel.RunEvent, event);
  if (runLog) {
    void runLog.writeEvent(event).catch(() => {
      // best-effort log persistence
    });
  }
}

function log(
  window: BrowserWindow | null,
  runId: string,
  level: 'info' | 'warn' | 'error',
  message: string,
  runLog?: RunLog,
): void {
  emit(window, { kind: 'log', runId, level, message }, runLog);
}

/**
 * Pre-flight checks before running endpoints. Catches the common, easily-
 * surfaced failure modes inline so the user isn't told mid-run that the
 * output folder doesn't exist or the API key was revoked.
 */
async function preflight(
  client: CommerceOsClient,
  outputDir: string,
  parameters: Record<string, unknown>,
  manifest: BundleManifest,
  signal: AbortSignal,
): Promise<void> {
  for (const p of manifest.parameters) {
    if (!p.required) continue;
    const v = parameters[p.name];
    if (v == null || v === '') {
      throw new Error(`required parameter "${p.name}" is missing`);
    }
  }
  await fs.mkdir(outputDir, { recursive: true });
  const probe = path.join(outputDir, `.heads-extractor-write-test-${Date.now()}`);
  try {
    await fs.writeFile(probe, '');
  } catch (err) {
    throw new Error(`output directory is not writable: ${(err as Error).message}`);
  } finally {
    await fs.rm(probe, { force: true });
  }
  await client.ping(signal);
}

/**
 * Upsert every `install: true` mapped type onto the tenant in a single
 * `PUT /api/v1/mapped-types` call — the collection endpoint takes an array
 * and idempotently creates or replaces each entry by `identifiers.mappedTypeName`.
 *
 * If any install fails, the error propagates and the run is marked failed.
 */
async function installMappedTypes(
  runId: string,
  window: BrowserWindow | null,
  client: CommerceOsClient,
  manifest: BundleManifest,
  installPath: string,
  signal: AbortSignal,
  runLog: RunLog,
): Promise<void> {
  const toInstall = manifest.mappedTypes.filter((m) => m.install && m.file);
  if (toInstall.length === 0) return;

  const bodies: unknown[] = [];
  const names: string[] = [];
  for (const ref of toInstall) {
    if (signal.aborted) return;
    const file = ref.file!;
    const absFile = path.join(installPath, file);
    try {
      const raw = await fs.readFile(absFile, 'utf-8');
      bodies.push(JSON.parse(raw));
      names.push(ref.name);
    } catch (err) {
      throw new Error(
        `mapped type "${ref.name}" — could not read ${file}: ${(err as Error).message}`,
      );
    }
  }

  await client.putJson({
    path: '/api/v1/mapped-types',
    body: bodies,
    signal,
  });
  for (const name of names) {
    log(window, runId, 'info', `installed mapped type "${name}"`, runLog);
  }
}

async function writeCsv(
  filePath: string,
  rows: AsyncIterable<unknown>,
  fmt: Extract<OutputFormat, { format: 'csv' }>,
): Promise<{ rows: number }> {
  let count = 0;
  let columns: string[] | undefined;
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const handle = await fs.open(filePath, 'w');
  try {
    const eol = fmt.lineEnding === 'lf' ? '\n' : '\r\n';
    if (fmt.encoding === 'utf-8-bom') await handle.write('﻿');
    for await (const row of rows) {
      if (typeof row !== 'object' || row === null) continue;
      const obj = row as Record<string, unknown>;
      if (!columns) {
        columns = Object.keys(obj);
        if (fmt.includeHeader) {
          await handle.write(columns.map((c) => quote(c, fmt)).join(fmt.delimiter) + eol);
        }
      }
      const line = columns.map((c) => quote(formatScalar(obj[c]), fmt)).join(fmt.delimiter);
      await handle.write(line + eol);
      count++;
    }
  } finally {
    await handle.close();
  }
  return { rows: count };
}

function formatScalar(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v);
}

function quote(value: string, fmt: Extract<OutputFormat, { format: 'csv' }>): string {
  const needsQuote =
    value.includes(fmt.delimiter) ||
    value.includes('\n') ||
    value.includes('\r') ||
    value.includes(fmt.quote);
  if (!needsQuote) return value;
  const q = fmt.quote;
  return q + value.split(q).join(q + q) + q;
}

async function writeNdjson(
  filePath: string,
  rows: AsyncIterable<unknown>,
): Promise<{ rows: number }> {
  let count = 0;
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const handle = await fs.open(filePath, 'w');
  try {
    for await (const row of rows) {
      await handle.write(JSON.stringify(row) + '\n');
      count++;
    }
  } finally {
    await handle.close();
  }
  return { rows: count };
}

async function writeJson(
  filePath: string,
  rows: AsyncIterable<unknown>,
  pretty: boolean,
): Promise<{ rows: number }> {
  const all: unknown[] = [];
  for await (const r of rows) all.push(r);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(all, null, pretty ? 2 : 0));
  return { rows: all.length };
}

async function collectRecords(
  client: CommerceOsClient,
  endpoint: Endpoint,
  resolvedPath: string,
  signal: AbortSignal,
): Promise<unknown[]> {
  if (endpoint.fetchFormat === 'ndjson') {
    const out: unknown[] = [];
    for await (const r of client.streamNdjson({
      path: resolvedPath,
      query: endpoint.query,
      headers: endpoint.headers,
      signal,
    })) {
      out.push(r);
    }
    return out;
  }
  const res = await client.getJson<unknown>({
    path: resolvedPath,
    query: endpoint.query,
    headers: endpoint.headers,
    signal,
  });
  return Array.isArray(res) ? res : [res];
}

async function* tee(records: unknown[]): AsyncIterableIterator<unknown> {
  for (const r of records) yield r;
}

/** Count `\n` occurrences in a string without allocating split arrays. */
function countLines(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

/**
 * Write a CSV string straight to disk — used when `fetchFormat: 'csv'` lets
 * CommerceOS serialize the rows server-side. The bundle's CSV output options
 * (delimiter, encoding, etc.) are deliberately ignored in this mode: the
 * runtime does not re-parse and re-format CSV.
 */
async function writeCsvPassthrough(filePath: string, csv: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, csv);
}

/** Look up per-column documentation for an endpoint's mapped type. */
function docsForEndpoint(
  manifest: BundleManifest,
  endpoint: Endpoint,
): Record<string, string> | undefined {
  if (!endpoint.mappedType) return undefined;
  const ref = manifest.mappedTypes.find((m) => m.name === endpoint.mappedType);
  return ref?.docs;
}

async function runEndpointCsv(
  runId: string,
  window: BrowserWindow | null,
  client: CommerceOsClient,
  manifest: BundleManifest,
  endpoint: Endpoint,
  resolvedPath: string,
  outputDir: string,
  parameters: Record<string, string>,
  signal: AbortSignal,
  runLog: RunLog,
  dataByEndpoint: Map<string, SheetSource>,
): Promise<void> {
  const csv = await client.getCsv({
    path: resolvedPath,
    query: endpoint.query,
    headers: endpoint.headers,
    signal,
    timeoutMs: 0,
  });
  dataByEndpoint.set(endpoint.id, { kind: 'csv', csv });
  // Heuristic row count: total non-empty lines minus the header row.
  const totalLines = countLines(csv.endsWith('\n') ? csv : csv + '\n');
  const rows = Math.max(0, totalLines - 1);
  emit(window, { kind: 'progress', runId, endpointId: endpoint.id, rows }, runLog);
  if (rows === 0) {
    log(
      window,
      runId,
      'warn',
      `${endpoint.id}: 0 rows returned — output files will be empty`,
      runLog,
    );
  }

  const filesWritten: string[] = [];
  for (const out of endpoint.outputs) {
    const filename = interpolate(out.filename, { ...parameters, endpointId: endpoint.id });
    const fullPath = path.join(outputDir, filename);
    if (out.format === 'csv') {
      await writeCsvPassthrough(fullPath, csv);
      filesWritten.push(fullPath);
    } else if (out.format === 'xlsx') {
      const tmpCsv = fullPath.replace(/\.xlsx?$/i, '.tmp.csv');
      await writeCsvPassthrough(tmpCsv, csv);
      await csvToXlsx(tmpCsv, fullPath, {
        sheetName: out.sheetName,
        autoDetect: out.autoDetectTypes,
        includeHeader: out.includeHeader,
        docs: docsForEndpoint(manifest, endpoint),
      });
      await fs.rm(tmpCsv, { force: true });
      filesWritten.push(fullPath);
    } else {
      // Manifest validation rejects this, but guard at runtime too.
      throw new Error(
        `endpoint "${endpoint.id}" cannot produce ${out.format} output from a CSV fetch`,
      );
    }
  }

  emit(
    window,
    {
      kind: 'endpoint-finished',
      runId,
      endpointId: endpoint.id,
      files: filesWritten,
      rows,
    },
    runLog,
  );
}

async function runEndpoint(
  runId: string,
  window: BrowserWindow | null,
  client: CommerceOsClient,
  manifest: BundleManifest,
  endpoint: Endpoint,
  outputDir: string,
  parameters: Record<string, string>,
  signal: AbortSignal,
  runLog: RunLog,
  dataByEndpoint: Map<string, SheetSource>,
): Promise<void> {
  emit(window, { kind: 'endpoint-started', runId, endpointId: endpoint.id }, runLog);
  const resolvedPath = applyMappedType(interpolate(endpoint.path, parameters), endpoint.mappedType);
  try {
    if (endpoint.fetchFormat === 'csv') {
      await runEndpointCsv(
        runId,
        window,
        client,
        manifest,
        endpoint,
        resolvedPath,
        outputDir,
        parameters,
        signal,
        runLog,
        dataByEndpoint,
      );
      return;
    }

    const records = await collectRecords(client, endpoint, resolvedPath, signal);
    dataByEndpoint.set(endpoint.id, { kind: 'records', records });
    emit(
      window,
      {
        kind: 'progress',
        runId,
        endpointId: endpoint.id,
        rows: records.length,
      },
      runLog,
    );
    if (records.length === 0) {
      log(
        window,
        runId,
        'warn',
        `${endpoint.id}: 0 rows returned — output files will be empty`,
        runLog,
      );
    }

    const filesWritten: string[] = [];
    for (const out of endpoint.outputs) {
      const filename = interpolate(out.filename, { ...parameters, endpointId: endpoint.id });
      const fullPath = path.join(outputDir, filename);
      if (out.format === 'csv') {
        await writeCsv(fullPath, tee(records), out);
        filesWritten.push(fullPath);
      } else if (out.format === 'xlsx') {
        const tmpCsv = fullPath.replace(/\.xlsx?$/i, '.tmp.csv');
        const csvFmt: Extract<OutputFormat, { format: 'csv' }> = {
          format: 'csv',
          filename: '',
          delimiter: ',',
          quote: '"',
          includeHeader: out.includeHeader,
          encoding: 'utf-8',
          lineEnding: 'lf',
        };
        await writeCsv(tmpCsv, tee(records), csvFmt);
        await csvToXlsx(tmpCsv, fullPath, {
          sheetName: out.sheetName,
          autoDetect: out.autoDetectTypes,
          includeHeader: out.includeHeader,
          docs: docsForEndpoint(manifest, endpoint),
        });
        await fs.rm(tmpCsv, { force: true });
        filesWritten.push(fullPath);
      } else if (out.format === 'ndjson') {
        await writeNdjson(fullPath, tee(records));
        filesWritten.push(fullPath);
      } else if (out.format === 'json') {
        await writeJson(fullPath, tee(records), out.pretty);
        filesWritten.push(fullPath);
      }
    }

    emit(
      window,
      {
        kind: 'endpoint-finished',
        runId,
        endpointId: endpoint.id,
        files: filesWritten,
        rows: records.length,
      },
      runLog,
    );
  } catch (err) {
    emit(
      window,
      {
        kind: 'endpoint-failed',
        runId,
        endpointId: endpoint.id,
        error: (err as Error).message,
      },
      runLog,
    );
  }
}

/**
 * After every endpoint has either succeeded or failed, walk
 * `manifest.workbooks` and emit a single XLSX file per workbook. Each sheet
 * pulls from the in-run `dataByEndpoint` cache so we never refetch.
 *
 * Sheets whose source endpoint failed (no entry in the cache) are skipped
 * with a warning rather than blocking the rest of the workbook.
 */
async function writeWorkbooks(
  runId: string,
  window: BrowserWindow | null,
  manifest: BundleManifest,
  outputDir: string,
  parameters: Record<string, string>,
  dataByEndpoint: Map<string, SheetSource>,
  runLog: RunLog,
): Promise<void> {
  for (const wb of manifest.workbooks) {
    const filename = interpolate(wb.filename, parameters);
    const fullPath = path.join(outputDir, filename);
    const sheets: Parameters<typeof composeWorkbook>[1] = [];
    for (const sheet of wb.sheets) {
      const source = dataByEndpoint.get(sheet.endpoint);
      if (!source) {
        log(
          window,
          runId,
          'warn',
          `workbook "${filename}": skipping sheet for endpoint "${sheet.endpoint}" — no data was fetched`,
          runLog,
        );
        continue;
      }
      const ep = manifest.endpoints.find((e) => e.id === sheet.endpoint);
      sheets.push({
        name: sheet.name ?? ep?.label ?? sheet.endpoint,
        source,
        autoDetect: sheet.autoDetectTypes ?? wb.autoDetectTypes,
        includeHeader: sheet.includeHeader ?? wb.includeHeader,
        docs: ep ? docsForEndpoint(manifest, ep) : undefined,
      });
    }
    if (sheets.length === 0) {
      log(
        window,
        runId,
        'warn',
        `workbook "${filename}": no sheets had data — file not written`,
        runLog,
      );
      continue;
    }
    await composeWorkbook(fullPath, sheets);
    log(
      window,
      runId,
      'info',
      `workbook "${filename}" written with ${sheets.length} sheet(s)`,
      runLog,
    );
  }
}

async function startRun(
  input: RunStartInput,
  getWindow: () => BrowserWindow | null,
): Promise<{ runId: string }> {
  const bundles = await listInstalledBundles();
  const bundle = bundles.find((b) => b.id === input.bundleId);
  if (!bundle) throw new Error(`bundle not installed: ${input.bundleId}`);

  const creds = await loadCredentials(input.bundleId);
  if (!creds) throw new Error('credentials not set for this bundle');

  const runId = newRunId();
  const controller = new AbortController();
  active.set(runId, controller);

  const endpoints = input.endpointIds
    ? bundle.manifest.endpoints.filter((e) => input.endpointIds!.includes(e.id))
    : bundle.manifest.endpoints;

  let baseUrl: string;
  try {
    baseUrl = await resolveTenantBaseUrl(bundle);
  } catch (err) {
    throw new Error((err as Error).message);
  }
  const client = new CommerceOsClient({ baseUrl, credentials: creds });

  // Fire-and-forget; events stream back over IPC.
  void (async () => {
    const window = getWindow();
    const runLog = await openRunLog(runId);
    emit(
      window,
      {
        kind: 'started',
        runId,
        endpointIds: endpoints.map((e) => e.id),
      },
      runLog,
    );
    const resolvedParams = resolveParams(input.parameters, bundle.manifest);
    try {
      try {
        await preflight(
          client,
          input.outputDir,
          input.parameters,
          bundle.manifest,
          controller.signal,
        );
      } catch (err) {
        log(window, runId, 'error', `pre-flight check failed: ${(err as Error).message}`, runLog);
        emit(window, { kind: 'finished', runId }, runLog);
        return;
      }

      try {
        await installMappedTypes(
          runId,
          window,
          client,
          bundle.manifest,
          bundle.installPath,
          controller.signal,
          runLog,
        );
      } catch (err) {
        log(
          window,
          runId,
          'error',
          `mapped type install failed: ${(err as Error).message}`,
          runLog,
        );
        emit(window, { kind: 'finished', runId }, runLog);
        return;
      }

      const dataByEndpoint = new Map<string, SheetSource>();
      for (const ep of endpoints) {
        if (controller.signal.aborted) break;
        await runEndpoint(
          runId,
          window,
          client,
          bundle.manifest,
          ep,
          input.outputDir,
          resolvedParams,
          controller.signal,
          runLog,
          dataByEndpoint,
        );
      }

      if (!controller.signal.aborted && bundle.manifest.workbooks.length > 0) {
        try {
          await writeWorkbooks(
            runId,
            window,
            bundle.manifest,
            input.outputDir,
            resolvedParams,
            dataByEndpoint,
            runLog,
          );
        } catch (err) {
          log(window, runId, 'error', `workbook write failed: ${(err as Error).message}`, runLog);
        }
      }

      emit(
        window,
        controller.signal.aborted ? { kind: 'cancelled', runId } : { kind: 'finished', runId },
        runLog,
      );
    } finally {
      await runLog.close();
      active.delete(runId);
    }
  })();

  return { runId };
}

function cancelRun(runId: string): void {
  const ctrl = active.get(runId);
  if (ctrl) ctrl.abort();
}

export function registerRunHandlers(ipc: IpcMain, getWindow: () => BrowserWindow | null): void {
  ipc.handle(IpcChannel.RunStart, (_e, input: RunStartInput) => startRun(input, getWindow));
  ipc.handle(IpcChannel.RunCancel, (_e, runId: string) => cancelRun(runId));
}
