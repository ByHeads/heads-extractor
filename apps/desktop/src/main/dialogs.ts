import { dialog, shell, BrowserWindow, type IpcMain } from 'electron';
import { IpcChannel } from '../shared/ipc.js';

async function pickDirectory(
  window: BrowserWindow | null,
  defaultPath?: string,
): Promise<string | undefined> {
  const opts: Electron.OpenDialogOptions = {
    properties: ['openDirectory', 'createDirectory'],
  };
  if (defaultPath) opts.defaultPath = defaultPath;
  const res = window
    ? await dialog.showOpenDialog(window, opts)
    : await dialog.showOpenDialog(opts);
  if (res.canceled || res.filePaths.length === 0) return undefined;
  return res.filePaths[0];
}

async function pickFile(
  window: BrowserWindow | null,
  extensions: string[],
): Promise<string | undefined> {
  const opts: Electron.OpenDialogOptions = {
    properties: ['openFile'],
    filters: [{ name: 'Bundle', extensions }],
  };
  const res = window
    ? await dialog.showOpenDialog(window, opts)
    : await dialog.showOpenDialog(opts);
  if (res.canceled || res.filePaths.length === 0) return undefined;
  return res.filePaths[0];
}

export interface ConfirmOptions {
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

async function confirm(window: BrowserWindow | null, opts: ConfirmOptions): Promise<boolean> {
  const buttons = [opts.confirmLabel ?? 'Confirm', opts.cancelLabel ?? 'Cancel'];
  const dialogOpts: Electron.MessageBoxOptions = {
    type: opts.destructive ? 'warning' : 'question',
    title: opts.title,
    message: opts.message,
    buttons,
    defaultId: 1, // Cancel — safer default
    cancelId: 1,
  };
  if (opts.detail) dialogOpts.detail = opts.detail;
  const res = window
    ? await dialog.showMessageBox(window, dialogOpts)
    : await dialog.showMessageBox(dialogOpts);
  return res.response === 0;
}

export function registerDialogHandlers(ipc: IpcMain, getWindow: () => BrowserWindow | null): void {
  ipc.handle(IpcChannel.DialogPickDirectory, (_e, defaultPath?: string) =>
    pickDirectory(getWindow(), defaultPath),
  );
  ipc.handle(IpcChannel.DialogPickFile, (_e, extensions: string[]) =>
    pickFile(getWindow(), extensions),
  );
  ipc.handle(IpcChannel.DialogConfirm, (_e, opts: ConfirmOptions) => confirm(getWindow(), opts));
  ipc.handle(IpcChannel.ShellOpenPath, async (_e, target: string) => {
    const err = await shell.openPath(target);
    if (err) throw new Error(err);
  });
}
