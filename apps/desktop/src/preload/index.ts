import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import {
  IpcChannel,
  type AppInfo,
  type BundleImportResult,
  type BundleState,
  type CredentialsInput,
  type InstalledBundle,
  type RunEvent,
  type RunStartInput,
  type UpdaterStatus,
} from '../shared/ipc.js';

const api = {
  /**
   * Resolve a dragged File to its absolute filesystem path. Replaces the
   * deprecated `File.path` property removed/deprecated in Electron 32+.
   */
  getDroppedFilePath: (file: File): string => webUtils.getPathForFile(file),

  listBundles: (): Promise<InstalledBundle[]> => ipcRenderer.invoke(IpcChannel.BundleList),

  importBundleFromPath: (path: string): Promise<BundleImportResult> =>
    ipcRenderer.invoke(IpcChannel.BundleImportFromPath, path),

  removeBundle: (id: string): Promise<void> => ipcRenderer.invoke(IpcChannel.BundleRemove, id),

  testCredentials: (
    bundleId: string,
    creds: CredentialsInput,
  ): Promise<{ ok: true } | { ok: false; error: string }> =>
    ipcRenderer.invoke(IpcChannel.CredentialsTest, bundleId, creds),

  saveCredentials: (bundleId: string, creds: CredentialsInput): Promise<void> =>
    ipcRenderer.invoke(IpcChannel.CredentialsSave, bundleId, creds),

  loadCredentials: (bundleId: string): Promise<CredentialsInput | undefined> =>
    ipcRenderer.invoke(IpcChannel.CredentialsLoad, bundleId),

  clearCredentials: (bundleId: string): Promise<void> =>
    ipcRenderer.invoke(IpcChannel.CredentialsClear, bundleId),

  fetchParameterOptions: (
    bundleId: string,
    parameterName: string,
  ): Promise<Array<{ value: string; label: string; group?: string }>> =>
    ipcRenderer.invoke(IpcChannel.ParametersFetchOptions, bundleId, parameterName),

  startRun: (input: RunStartInput): Promise<{ runId: string }> =>
    ipcRenderer.invoke(IpcChannel.RunStart, input),

  cancelRun: (runId: string): Promise<void> => ipcRenderer.invoke(IpcChannel.RunCancel, runId),

  onRunEvent: (cb: (event: RunEvent) => void): (() => void) => {
    const handler = (_: IpcRendererEvent, event: RunEvent): void => cb(event);
    ipcRenderer.on(IpcChannel.RunEvent, handler);
    return () => ipcRenderer.off(IpcChannel.RunEvent, handler);
  },

  pickDirectory: (defaultPath?: string): Promise<string | undefined> =>
    ipcRenderer.invoke(IpcChannel.DialogPickDirectory, defaultPath),

  pickBundleFile: (): Promise<string | undefined> =>
    ipcRenderer.invoke(IpcChannel.DialogPickFile, ['heads-bundle', 'zip']),

  confirm: (opts: {
    title: string;
    message: string;
    detail?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    destructive?: boolean;
  }): Promise<boolean> => ipcRenderer.invoke(IpcChannel.DialogConfirm, opts),

  openPath: (target: string): Promise<void> => ipcRenderer.invoke(IpcChannel.ShellOpenPath, target),

  getBundleState: (bundleId: string): Promise<BundleState> =>
    ipcRenderer.invoke(IpcChannel.StateGet, bundleId),

  setBundleState: (bundleId: string, state: BundleState): Promise<void> =>
    ipcRenderer.invoke(IpcChannel.StateSet, bundleId, state),

  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke(IpcChannel.AppInfo),

  openLogs: (): Promise<void> => ipcRenderer.invoke(IpcChannel.AppOpenLogs),

  getUpdaterStatus: (): Promise<UpdaterStatus> => ipcRenderer.invoke(IpcChannel.AppUpdaterStatus),

  restartForUpdate: (): Promise<void> => ipcRenderer.invoke(IpcChannel.AppUpdaterRestart),

  onUpdaterStatus: (cb: (status: UpdaterStatus) => void): (() => void) => {
    const handler = (_: IpcRendererEvent, status: UpdaterStatus): void => cb(status);
    ipcRenderer.on(IpcChannel.AppUpdaterStatus, handler);
    return () => ipcRenderer.off(IpcChannel.AppUpdaterStatus, handler);
  },

  onMenuImportBundle: (cb: () => void): (() => void) => {
    const handler = (): void => cb();
    ipcRenderer.on('menu:import-bundle', handler);
    return () => ipcRenderer.off('menu:import-bundle', handler);
  },

  onBundleOpenFromOs: (cb: (path: string) => void): (() => void) => {
    const handler = (_: IpcRendererEvent, p: string): void => cb(p);
    ipcRenderer.on('bundle:open-from-os', handler);
    return () => ipcRenderer.off('bundle:open-from-os', handler);
  },
} as const;

contextBridge.exposeInMainWorld('extractor', api);

export type ExtractorApi = typeof api;
