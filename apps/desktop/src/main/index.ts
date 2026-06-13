import { app, BrowserWindow, ipcMain, Menu, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerBundleHandlers } from './bundles.js';
import { registerCredentialHandlers } from './credentials.js';
import { registerRunHandlers } from './runner.js';
import { registerParameterHandlers } from './parameters.js';
import { registerDialogHandlers } from './dialogs.js';
import { registerStateHandlers } from './state.js';
import { registerAppInfoHandlers } from './app-info.js';
import { registerUpdater } from './updater.js';
import { buildAppMenu } from './menu.js';
import { getInitialBounds, trackWindowState } from './window-state.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mainWindow: BrowserWindow | null = null;
/** Bundle paths queued by argv / open-file before the renderer is ready. */
const pendingImports: string[] = [];

function looksLikeBundlePath(p: string): boolean {
  return p.endsWith('.heads-bundle') || p.endsWith('.zip');
}

function queueImport(p: string): void {
  if (!looksLikeBundlePath(p)) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('bundle:open-from-os', p);
  } else {
    pendingImports.push(p);
  }
}

async function createWindow(): Promise<void> {
  const { bounds, maximize } = await getInitialBounds();
  const isMac = process.platform === 'darwin';
  // macOS reads the dock icon from the bundled .icns and ignores
  // BrowserWindow.icon, so we only set it on Windows/Linux. The path
  // resolves from `out/main` up to the packaged `resources/icon.png`.
  const iconPath = path.join(__dirname, '../../resources/icon.png');
  mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 760,
    minHeight: 520,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0f1115',
    ...(isMac ? {} : { icon: iconPath }),
    // On macOS, hide the title bar but reveal the traffic-light controls on hover.
    // On Windows/Linux, drop the chrome and let the renderer paint over the full surface.
    ...(isMac
      ? { titleBarStyle: 'customButtonsOnHover' as const, frame: false }
      : { frame: false }),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.mjs'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  trackWindowState(mainWindow);

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show();
    if (maximize) mainWindow?.maximize();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-finish-load', () => {
    for (const p of pendingImports.splice(0)) {
      mainWindow?.webContents.send('bundle:open-from-os', p);
    }
  });

  if (process.env['ELECTRON_RENDERER_URL']) {
    await mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    await mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

// ---------- App lifecycle ----------

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    for (const arg of argv.slice(1)) queueImport(arg);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

// macOS: file dragged onto dock icon.
app.on('open-file', (event, p) => {
  event.preventDefault();
  queueImport(p);
});

// Initial argv (Windows/Linux launched with a path).
for (const arg of process.argv.slice(1)) queueImport(arg);

app.whenReady().then(async () => {
  registerBundleHandlers(ipcMain);
  registerCredentialHandlers(ipcMain);
  registerParameterHandlers(ipcMain);
  registerStateHandlers(ipcMain);
  registerAppInfoHandlers(ipcMain);
  registerDialogHandlers(ipcMain, () => mainWindow);
  registerRunHandlers(ipcMain, () => mainWindow);
  registerUpdater(ipcMain, () => mainWindow);

  Menu.setApplicationMenu(buildAppMenu(() => mainWindow));

  await createWindow();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) await createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
