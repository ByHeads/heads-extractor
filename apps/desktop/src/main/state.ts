import { promises as fs } from 'node:fs';
import path from 'node:path';
import { app, type IpcMain } from 'electron';
import { IpcChannel, type BundleState } from '../shared/ipc.js';

interface StoreShape {
  bundles: Record<string, BundleState>;
}

function statePath(): string {
  return path.join(app.getPath('userData'), 'state.json');
}

async function readStore(): Promise<StoreShape> {
  try {
    const raw = await fs.readFile(statePath(), 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoreShape>;
    return { bundles: parsed.bundles ?? {} };
  } catch {
    return { bundles: {} };
  }
}

async function writeStore(store: StoreShape): Promise<void> {
  await fs.mkdir(path.dirname(statePath()), { recursive: true });
  await fs.writeFile(statePath(), JSON.stringify(store, null, 2));
}

async function getBundleState(bundleId: string): Promise<BundleState> {
  const store = await readStore();
  return store.bundles[bundleId] ?? {};
}

async function setBundleState(bundleId: string, state: BundleState): Promise<void> {
  const store = await readStore();
  store.bundles[bundleId] = { ...store.bundles[bundleId], ...state };
  await writeStore(store);
}

export { getBundleState };

export function registerStateHandlers(ipc: IpcMain): void {
  ipc.handle(IpcChannel.StateGet, (_e, bundleId: string) => getBundleState(bundleId));
  ipc.handle(IpcChannel.StateSet, (_e, bundleId: string, state: BundleState) =>
    setBundleState(bundleId, state),
  );
}
