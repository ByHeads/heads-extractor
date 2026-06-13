import type { BundleManifest } from '@heads-extractor/bundle-schema';
import type { ValidationIssue } from '@heads-extractor/bundle-validator';

/**
 * Names of all IPC channels. Used as a discriminated union for type-safe
 * invoke/handle wiring between renderer and main.
 */
export const IpcChannel = {
  BundleList: 'bundle:list',
  BundleImportFromPath: 'bundle:import-from-path',
  BundleRemove: 'bundle:remove',

  CredentialsTest: 'credentials:test',
  CredentialsSave: 'credentials:save',
  CredentialsLoad: 'credentials:load',
  CredentialsClear: 'credentials:clear',

  ParametersFetchOptions: 'parameters:fetch-options',

  RunStart: 'run:start',
  RunCancel: 'run:cancel',
  RunEvent: 'run:event',

  DialogPickDirectory: 'dialog:pick-directory',
  DialogPickFile: 'dialog:pick-file',
  DialogConfirm: 'dialog:confirm',
  ShellOpenPath: 'shell:open-path',

  StateGet: 'state:get',
  StateSet: 'state:set',

  AppInfo: 'app:info',
  AppOpenLogs: 'app:open-logs',
  AppUpdaterStatus: 'app:updater-status',
  AppUpdaterRestart: 'app:updater-restart',
} as const;

export type IpcChannel = (typeof IpcChannel)[keyof typeof IpcChannel];

export type CredentialsInput =
  | { kind: 'api-key'; apiKey: string }
  | { kind: 'oauth2-client-credentials'; clientId: string; clientSecret: string };

export interface InstalledBundle {
  id: string;
  manifest: BundleManifest;
  /** Absolute path to the extracted bundle directory on disk. */
  installPath: string;
  installedAt: string;
}

export interface BundleImportResult {
  ok: boolean;
  bundle?: InstalledBundle;
  issues: ValidationIssue[];
}

export interface RunStartInput {
  bundleId: string;
  outputDir: string;
  parameters: Record<string, unknown>;
  /** When provided, only run these endpoint IDs from the bundle. */
  endpointIds?: string[];
}

export type RunEvent =
  | { kind: 'started'; runId: string; endpointIds: string[] }
  | { kind: 'log'; runId: string; level: 'info' | 'warn' | 'error'; message: string }
  | { kind: 'endpoint-started'; runId: string; endpointId: string }
  | { kind: 'progress'; runId: string; endpointId: string; rows: number }
  | {
      kind: 'endpoint-finished';
      runId: string;
      endpointId: string;
      files: string[];
      rows: number;
    }
  | { kind: 'endpoint-failed'; runId: string; endpointId: string; error: string }
  | { kind: 'finished'; runId: string }
  | { kind: 'cancelled'; runId: string };

/** Per-bundle UI state that survives across launches. */
export interface BundleState {
  lastParameters?: Record<string, unknown>;
  lastOutputDir?: string;
  /**
   * User-entered tenant base URL for this bundle. Overrides any default
   * shipped in `manifest.tenant.baseUrl`. Standard bundles ship without a
   * default and rely entirely on this field.
   */
  tenantBaseUrl?: string;
}

export interface AppInfo {
  appVersion: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  platform: NodeJS.Platform;
  repoUrl: string;
}

export type UpdaterStatus =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'available'; version: string }
  | { kind: 'downloading'; percent: number; version: string }
  | { kind: 'downloaded'; version: string }
  | { kind: 'none' }
  | { kind: 'error'; message: string };
