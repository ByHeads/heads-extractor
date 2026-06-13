import { app } from 'electron';
import path from 'node:path';

export function bundleStoreDir(): string {
  return path.join(app.getPath('userData'), 'bundles');
}

export function credentialsStorePath(): string {
  return path.join(app.getPath('userData'), 'credentials.json');
}
