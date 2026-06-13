import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { IpcMain } from 'electron';
import { readBundle, validateBundle } from '@heads-extractor/bundle-validator';
import { IpcChannel, type BundleImportResult, type InstalledBundle } from '../shared/ipc.js';
import { bundleStoreDir } from './paths.js';

async function ensureStoreDir(): Promise<string> {
  const dir = bundleStoreDir();
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function listInstalledBundles(): Promise<InstalledBundle[]> {
  const dir = await ensureStoreDir();
  const ents = await fs.readdir(dir, { withFileTypes: true });
  const out: InstalledBundle[] = [];
  for (const ent of ents) {
    if (!ent.isDirectory()) continue;
    const installPath = path.join(dir, ent.name);
    try {
      const source = await readBundle(installPath);
      const result = validateBundle(source);
      if (!result.ok || !result.manifest) continue;
      const stat = await fs.stat(installPath);
      out.push({
        id: result.manifest.id,
        manifest: result.manifest,
        installPath,
        installedAt: stat.mtime.toISOString(),
      });
    } catch {
      // Skip unreadable directories rather than crash the list.
    }
  }
  return out.sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
}

async function importBundleFromPath(srcPath: string): Promise<BundleImportResult> {
  const source = await readBundle(srcPath);
  const result = validateBundle(source);
  if (!result.ok || !result.manifest) {
    return { ok: false, issues: result.issues };
  }
  const dir = await ensureStoreDir();
  const target = path.join(dir, sanitizeId(result.manifest.id));
  await fs.rm(target, { recursive: true, force: true });
  await fs.mkdir(target, { recursive: true });
  for (const [rel, buf] of source.files) {
    const full = path.join(target, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, buf);
  }
  const stat = await fs.stat(target);
  return {
    ok: true,
    bundle: {
      id: result.manifest.id,
      manifest: result.manifest,
      installPath: target,
      installedAt: stat.mtime.toISOString(),
    },
    issues: result.issues,
  };
}

async function removeBundle(id: string): Promise<void> {
  const dir = await ensureStoreDir();
  const target = path.join(dir, sanitizeId(id));
  await fs.rm(target, { recursive: true, force: true });
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function registerBundleHandlers(ipc: IpcMain): void {
  ipc.handle(IpcChannel.BundleList, () => listInstalledBundles());
  ipc.handle(IpcChannel.BundleImportFromPath, (_e, srcPath: string) =>
    importBundleFromPath(srcPath),
  );
  ipc.handle(IpcChannel.BundleRemove, (_e, id: string) => removeBundle(id));
}
