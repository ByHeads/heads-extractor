import type { InstalledBundle } from '../shared/ipc.js';
import { getBundleState } from './state.js';

/**
 * Resolve the tenant base URL the runner / credentials / picker should use
 * for `bundle`. Preference order:
 *
 *   1. User override stored in `BundleState.tenantBaseUrl`.
 *   2. Manifest default (`manifest.tenant.baseUrl`).
 *
 * Throws when neither is set so callers can surface a clear "enter your
 * tenant URL" error instead of letting an empty string flow into `fetch`.
 */
export async function resolveTenantBaseUrl(bundle: InstalledBundle): Promise<string> {
  const state = await getBundleState(bundle.id);
  const url = state.tenantBaseUrl?.trim() || bundle.manifest.tenant?.baseUrl;
  if (!url) {
    throw new Error(
      `bundle "${bundle.manifest.name}" has no tenant URL set — enter it in the bundle's Tenant card before running`,
    );
  }
  return url;
}
