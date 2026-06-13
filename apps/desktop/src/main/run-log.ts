import { promises as fs } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import type { RunEvent } from '../shared/ipc.js';

/**
 * Per-run log files persisted to `userData/logs/<runId>.log`. Sensitive
 * tokens are scrubbed before write. Old log files are pruned to keep the
 * directory bounded.
 */

const MAX_LOG_FILES = 50;

function logsDir(): string {
  return path.join(app.getPath('userData'), 'logs');
}

export async function openRunLog(runId: string): Promise<RunLog> {
  const dir = logsDir();
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${sanitize(runId)}.log`);
  const handle = await fs.open(file, 'w');
  return {
    file,
    write: async (line: string) => {
      await handle.write(`${scrubSensitive(line)}\n`);
    },
    writeEvent: async (event: RunEvent) => {
      const stamp = formatStamp();
      const line = `${stamp} ${formatEvent(event)}`;
      await handle.write(`${scrubSensitive(line)}\n`);
    },
    close: async () => {
      await handle.close();
      await pruneOldLogs(dir);
    },
  };
}

export interface RunLog {
  file: string;
  write: (line: string) => Promise<void>;
  writeEvent: (event: RunEvent) => Promise<void>;
  close: () => Promise<void>;
}

/**
 * Strip likely-sensitive substrings: bearer tokens, x-api-key values, and
 * `client_secret=` query params. Defensive — under normal operation the
 * runner never emits these, but a stray ApiError that includes a URL with
 * a query param would otherwise leak.
 */
export function scrubSensitive(text: string): string {
  return text
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[redacted]')
    .replace(/(X-Api-Key:\s*)[^\s]+/gi, '$1[redacted]')
    .replace(/(client_secret=)[^&\s]+/gi, '$1[redacted]')
    .replace(/(apiKey=)[^&\s]+/gi, '$1[redacted]')
    .replace(/(access_token=)[^&\s]+/gi, '$1[redacted]')
    .replace(
      /("(?:access_token|client_secret|apiKey|api_key)"\s*:\s*")[^"]+(")/g,
      '$1[redacted]$2',
    );
}

function formatEvent(event: RunEvent): string {
  switch (event.kind) {
    case 'started':
      return `STARTED runId=${event.runId} endpoints=${event.endpointIds.join(',')}`;
    case 'log':
      return `LOG ${event.level.toUpperCase()} ${event.message}`;
    case 'endpoint-started':
      return `ENDPOINT_STARTED ${event.endpointId}`;
    case 'progress':
      return `PROGRESS ${event.endpointId} rows=${event.rows}`;
    case 'endpoint-finished':
      return `ENDPOINT_FINISHED ${event.endpointId} rows=${event.rows} files=${event.files.join('|')}`;
    case 'endpoint-failed':
      return `ENDPOINT_FAILED ${event.endpointId} error=${event.error}`;
    case 'finished':
      return `FINISHED runId=${event.runId}`;
    case 'cancelled':
      return `CANCELLED runId=${event.runId}`;
  }
}

function formatStamp(): string {
  return new Date().toISOString();
}

function sanitize(s: string): string {
  return s.replace(/[^a-zA-Z0-9._-]/g, '_');
}

async function pruneOldLogs(dir: string): Promise<void> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const files: Array<{ name: string; mtimeMs: number }> = [];
    for (const ent of entries) {
      if (!ent.isFile() || !ent.name.endsWith('.log')) continue;
      const stat = await fs.stat(path.join(dir, ent.name));
      files.push({ name: ent.name, mtimeMs: stat.mtimeMs });
    }
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const toRemove = files.slice(MAX_LOG_FILES);
    await Promise.all(toRemove.map((f) => fs.rm(path.join(dir, f.name), { force: true })));
  } catch {
    // best-effort
  }
}
