import { promises as fs } from 'node:fs';
import path from 'node:path';
import { app, screen, type BrowserWindow, type Rectangle } from 'electron';

interface WindowState {
  bounds: Rectangle;
  maximized: boolean;
}

const DEFAULT_BOUNDS: Rectangle = { x: 0, y: 0, width: 1100, height: 760 };

function statePath(): string {
  return path.join(app.getPath('userData'), 'window-state.json');
}

async function read(): Promise<WindowState | undefined> {
  try {
    const raw = await fs.readFile(statePath(), 'utf-8');
    const parsed = JSON.parse(raw) as WindowState;
    if (
      parsed.bounds &&
      typeof parsed.bounds.width === 'number' &&
      typeof parsed.bounds.height === 'number'
    ) {
      return parsed;
    }
  } catch {
    // fall through
  }
  return undefined;
}

async function write(state: WindowState): Promise<void> {
  await fs.mkdir(path.dirname(statePath()), { recursive: true });
  await fs.writeFile(statePath(), JSON.stringify(state, null, 2));
}

/**
 * Return initial bounds for the main window. Clamps to a visible display so
 * disconnected external monitors don't spawn the window off-screen.
 */
export async function getInitialBounds(): Promise<{ bounds: Rectangle; maximize: boolean }> {
  const state = await read();
  if (!state) return { bounds: DEFAULT_BOUNDS, maximize: false };
  const displays = screen.getAllDisplays();
  const onScreen = displays.some(
    (d) =>
      state.bounds.x + state.bounds.width > d.workArea.x &&
      state.bounds.x < d.workArea.x + d.workArea.width &&
      state.bounds.y + state.bounds.height > d.workArea.y &&
      state.bounds.y < d.workArea.y + d.workArea.height,
  );
  return {
    bounds: onScreen ? state.bounds : DEFAULT_BOUNDS,
    maximize: state.maximized,
  };
}

/**
 * Attach listeners that persist size + position whenever the window settles.
 * Debounced to avoid hammering the disk during resize drags.
 */
export function trackWindowState(window: BrowserWindow): void {
  let timer: NodeJS.Timeout | undefined;
  const save = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const bounds = window.getNormalBounds();
      void write({ bounds, maximized: window.isMaximized() });
    }, 500);
  };
  window.on('resize', save);
  window.on('move', save);
  window.on('maximize', save);
  window.on('unmaximize', save);
  window.on('close', () => {
    if (timer) clearTimeout(timer);
    const bounds = window.getNormalBounds();
    void write({ bounds, maximized: window.isMaximized() });
  });
}
