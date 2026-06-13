import { promises as fs } from 'node:fs';
import { safeStorage, type IpcMain } from 'electron';
import { CommerceOsClient } from '@heads-extractor/api-client';
import { IpcChannel, type CredentialsInput } from '../shared/ipc.js';
import { credentialsStorePath } from './paths.js';
import { listInstalledBundles } from './bundles.js';
import { resolveTenantBaseUrl } from './tenant.js';

type Store = Record<string, string>; // bundleId → base64(encrypted JSON of CredentialsInput)

async function readStore(): Promise<Store> {
  try {
    const raw = await fs.readFile(credentialsStorePath(), 'utf-8');
    return JSON.parse(raw) as Store;
  } catch {
    return {};
  }
}

async function writeStore(store: Store): Promise<void> {
  await fs.writeFile(credentialsStorePath(), JSON.stringify(store, null, 2), {
    mode: 0o600,
  });
}

async function saveCredentials(bundleId: string, creds: CredentialsInput): Promise<void> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error(
      'OS credential storage is not available on this machine; cannot save credentials securely.',
    );
  }
  const store = await readStore();
  const buf = safeStorage.encryptString(JSON.stringify(creds));
  store[bundleId] = buf.toString('base64');
  await writeStore(store);
}

async function loadCredentials(bundleId: string): Promise<CredentialsInput | undefined> {
  if (!safeStorage.isEncryptionAvailable()) return undefined;
  const store = await readStore();
  const enc = store[bundleId];
  if (!enc) return undefined;
  try {
    const buf = Buffer.from(enc, 'base64');
    return JSON.parse(safeStorage.decryptString(buf)) as CredentialsInput;
  } catch {
    return undefined;
  }
}

async function clearCredentials(bundleId: string): Promise<void> {
  const store = await readStore();
  delete store[bundleId];
  await writeStore(store);
}

async function testCredentials(
  bundleId: string,
  creds: CredentialsInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const bundles = await listInstalledBundles();
  const bundle = bundles.find((b) => b.id === bundleId);
  if (!bundle) return { ok: false, error: 'bundle not installed' };
  let baseUrl: string;
  try {
    baseUrl = await resolveTenantBaseUrl(bundle);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
  const client = new CommerceOsClient({ baseUrl, credentials: creds });
  try {
    await client.ping();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export function registerCredentialHandlers(ipc: IpcMain): void {
  ipc.handle(IpcChannel.CredentialsTest, (_e, bundleId: string, creds: CredentialsInput) =>
    testCredentials(bundleId, creds),
  );
  ipc.handle(IpcChannel.CredentialsSave, (_e, bundleId: string, creds: CredentialsInput) =>
    saveCredentials(bundleId, creds),
  );
  ipc.handle(IpcChannel.CredentialsLoad, (_e, bundleId: string) => loadCredentials(bundleId));
  ipc.handle(IpcChannel.CredentialsClear, (_e, bundleId: string) => clearCredentials(bundleId));
}

export { loadCredentials };
