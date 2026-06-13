import { app, type BrowserWindow, type IpcMain } from 'electron';
import electronUpdater from 'electron-updater';
import { IpcChannel, type UpdaterStatus } from '../shared/ipc.js';

const { autoUpdater } = electronUpdater;

let lastStatus: UpdaterStatus = { kind: 'idle' };

function emit(getWindow: () => BrowserWindow | null, status: UpdaterStatus): void {
  lastStatus = status;
  const w = getWindow();
  w?.webContents.send(IpcChannel.AppUpdaterStatus, status);
}

/**
 * Wire electron-updater events to renderer-side notifications and an
 * in-app banner. Only active when the app is packaged — running under
 * `electron-vite dev` will short-circuit.
 */
export function registerUpdater(ipc: IpcMain, getWindow: () => BrowserWindow | null): void {
  ipc.handle(IpcChannel.AppUpdaterStatus, () => lastStatus);
  ipc.handle(IpcChannel.AppUpdaterRestart, () => {
    autoUpdater.quitAndInstall();
  });

  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => emit(getWindow, { kind: 'checking' }));
  autoUpdater.on('update-available', (info) =>
    emit(getWindow, { kind: 'available', version: info.version }),
  );
  autoUpdater.on('update-not-available', () => emit(getWindow, { kind: 'none' }));
  autoUpdater.on('download-progress', (progress) => {
    emit(getWindow, {
      kind: 'downloading',
      percent: Math.round(progress.percent),
      version: lastStatusVersion(),
    });
  });
  autoUpdater.on('update-downloaded', (info) =>
    emit(getWindow, { kind: 'downloaded', version: info.version }),
  );
  autoUpdater.on('error', (err) =>
    emit(getWindow, { kind: 'error', message: err?.message ?? 'updater error' }),
  );

  // Kick off a check on startup; failures land in the error event.
  autoUpdater.checkForUpdates().catch((err) => {
    console.warn('auto-update check failed:', err);
  });
}

function lastStatusVersion(): string {
  if (lastStatus.kind === 'available') return lastStatus.version;
  if (lastStatus.kind === 'downloaded') return lastStatus.version;
  if (lastStatus.kind === 'downloading') return lastStatus.version;
  return '';
}
