import path from 'node:path';
import { app, shell, type IpcMain } from 'electron';
import { IpcChannel, type AppInfo } from '../shared/ipc.js';

const REPO_URL = 'https://github.com/ByHeads/heads-extractor';

function getAppInfo(): AppInfo {
  return {
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron ?? 'unknown',
    chromeVersion: process.versions.chrome ?? 'unknown',
    nodeVersion: process.versions.node,
    platform: process.platform,
    repoUrl: REPO_URL,
  };
}

async function openLogs(): Promise<void> {
  const logsDir = path.join(app.getPath('userData'), 'logs');
  const err = await shell.openPath(logsDir);
  if (err) {
    // The dir may not exist yet — fall back to opening userData.
    await shell.openPath(app.getPath('userData'));
  }
}

export function registerAppInfoHandlers(ipc: IpcMain): void {
  ipc.handle(IpcChannel.AppInfo, () => getAppInfo());
  ipc.handle(IpcChannel.AppOpenLogs, () => openLogs());
}
