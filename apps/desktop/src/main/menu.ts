import { app, BrowserWindow, Menu, MenuItemConstructorOptions, dialog, shell } from 'electron';

const REPO_URL = 'https://github.com/ByHeads/heads-extractor';

function showAbout(window: BrowserWindow | null): void {
  const detail = [
    `App version: ${app.getVersion()}`,
    `Electron: ${process.versions.electron}`,
    `Chrome: ${process.versions.chrome}`,
    `Node: ${process.versions.node}`,
    `Platform: ${process.platform}`,
    '',
    REPO_URL,
  ].join('\n');
  const opts: Electron.MessageBoxOptions = {
    type: 'info',
    title: 'About Heads Extractor',
    message: 'Heads Extractor',
    detail,
    buttons: ['Open repository', 'OK'],
    defaultId: 1,
    cancelId: 1,
  };
  const handle = (result: { response: number }): void => {
    if (result.response === 0) void shell.openExternal(REPO_URL);
  };
  if (window) {
    void dialog.showMessageBox(window, opts).then(handle);
  } else {
    void dialog.showMessageBox(opts).then(handle);
  }
}

export function buildAppMenu(getWindow: () => BrowserWindow | null): Menu {
  const isMac = process.platform === 'darwin';

  const fileMenu: MenuItemConstructorOptions = {
    label: '&File',
    submenu: [
      {
        label: 'Import Bundle…',
        accelerator: isMac ? 'Cmd+O' : 'Ctrl+O',
        click: () => getWindow()?.webContents.send('menu:import-bundle'),
      },
      { type: 'separator' },
      isMac ? { role: 'close' } : { role: 'quit' },
    ],
  };

  const editMenu: MenuItemConstructorOptions = {
    label: '&Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' },
    ],
  };

  const viewMenu: MenuItemConstructorOptions = {
    label: '&View',
    submenu: [
      { role: 'reload' },
      { role: 'forceReload' },
      { role: 'toggleDevTools' },
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
    ],
  };

  const helpMenu: MenuItemConstructorOptions = {
    label: '&Help',
    submenu: [
      {
        label: 'Open Logs Folder',
        click: async () => {
          const window = getWindow();
          // Delegate to the AppOpenLogs handler by emitting a synthetic event
          // would require IPC plumbing; just do it inline here.
          const { app: a } = await import('electron');
          const p = await import('node:path');
          const logsDir = p.join(a.getPath('userData'), 'logs');
          const err = await shell.openPath(logsDir);
          if (err) await shell.openPath(a.getPath('userData'));
          if (window) window.focus();
        },
      },
      {
        label: 'Repository on GitHub',
        click: () => void shell.openExternal(REPO_URL),
      },
      { type: 'separator' },
      {
        label: isMac ? 'About Heads Extractor' : 'About',
        click: () => showAbout(getWindow()),
      },
    ],
  };

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    fileMenu,
    editMenu,
    viewMenu,
    helpMenu,
  ];

  return Menu.buildFromTemplate(template);
}
