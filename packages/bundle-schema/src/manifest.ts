import { z } from 'zod';
import { Parameter } from './parameters.js';
import { Endpoint } from './endpoints.js';
import { Workbook } from './workbooks.js';
import { CURRENT_SCHEMA_VERSION } from './constants.js';

export const BundleAuth = z.object({
  /** Allowed authentication methods. The user picks one when configuring the bundle. */
  methods: z.array(z.enum(['oauth2-client-credentials', 'api-key'])).min(1),
  /**
   * OAuth2 scopes the bundle needs. Used only for display — the actual scopes
   * assigned to the client are configured on the tenant.
   */
  scopes: z.array(z.string()).default([]),
});
export type BundleAuth = z.infer<typeof BundleAuth>;

export const BundleTenant = z.object({
  /**
   * Optional default tenant base URL hint, e.g. "https://mycustomer.app.heads.com".
   * Standard bundles meant to ship across customers should omit this and let
   * each install enter their own URL. When present, the desktop app
   * pre-fills the field but the user can still edit it.
   */
  baseUrl: z.string().url().optional(),
});
export type BundleTenant = z.infer<typeof BundleTenant>;

export const MappedTypeRef = z.object({
  name: z.string().min(1),
  /** Path inside the bundle archive (relative to manifest), if shipped. */
  file: z.string().optional(),
  /** When true, install/upsert on the tenant the first time the bundle runs. */
  install: z.boolean().default(false),
  /**
   * Per-column documentation, keyed by the output column name (i.e. the
   * key in the mapped-type body). Surfaced as Excel header-cell notes in
   * the generated workbook so users can hover any column header for a
   * description. The validator warns when `docs` is partially populated
   * (some body keys covered, others missing) so docs don't drift.
   */
  docs: z.record(z.string()).optional(),
});
export type MappedTypeRef = z.infer<typeof MappedTypeRef>;

export const BundleManifest = z.object({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  id: z
    .string()
    .min(1)
    .regex(/^[a-z0-9][a-z0-9._-]{1,127}$/i, {
      message: 'bundle id must be a reverse-domain-ish slug',
    }),
  name: z.string().min(1),
  version: z
    .string()
    .regex(/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/, { message: 'version must be SemVer' }),
  description: z.string().optional(),
  vendor: z
    .object({
      name: z.string().min(1),
      url: z.string().url().optional(),
      contact: z.string().optional(),
    })
    .optional(),
  /**
   * Default tenant hint. Optional — when omitted, every install must enter
   * a tenant base URL before running.
   */
  tenant: BundleTenant.optional(),
  auth: BundleAuth,
  parameters: z.array(Parameter).default([]),
  mappedTypes: z.array(MappedTypeRef).default([]),
  endpoints: z.array(Endpoint).min(1),
  /**
   * Multi-sheet XLSX files. Each workbook lists endpoint→sheet mappings and
   * produces one .xlsx file with one tab per entry. Independent from each
   * endpoint's own `outputs[]`.
   */
  workbooks: z.array(Workbook).default([]),
});
export type BundleManifest = z.infer<typeof BundleManifest>;

/**
 * Parse + validate a manifest. Adds cross-field checks the discriminated
 * unions can't express on their own (e.g. endpoint.requires references
 * declared parameters; endpoint.mappedType references a declared mapped
 * type or is otherwise assumed pre-installed on the tenant).
 */
export function parseManifest(input: unknown): BundleManifest {
  const manifest = BundleManifest.parse(input);
  const paramNames = new Set<string>();
  for (const p of manifest.parameters) {
    paramNames.add(p.name);
    // Date ranges expose two derived placeholders for path/filename
    // interpolation: `{name_from}` and `{name_to}`. Pre-register them so
    // path checks accept them.
    if (p.type === 'dateRange') {
      paramNames.add(`${p.name}_from`);
      paramNames.add(`${p.name}_to`);
    }
  }
  const mappedTypeNames = new Set(manifest.mappedTypes.map((m) => m.name));

  for (const ep of manifest.endpoints) {
    for (const req of ep.requires) {
      if (!paramNames.has(req)) {
        throw new Error(
          `endpoint "${ep.id}" requires parameter "${req}" which is not declared in manifest.parameters`,
        );
      }
    }
    if (ep.mappedType && !mappedTypeNames.has(ep.mappedType)) {
      // Not declared in bundle — must exist on tenant. Surface as a soft warning via meta.
      // (Real warnings are emitted by bundle-validator; here we just allow it.)
    }
    // Path placeholder check: every {placeholder} must be a declared parameter.
    const placeholders = [...ep.path.matchAll(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g)].map((m) => m[1]!);
    for (const ph of placeholders) {
      if (!paramNames.has(ph)) {
        throw new Error(
          `endpoint "${ep.id}" path contains placeholder "{${ph}}" which is not a declared parameter`,
        );
      }
    }
    // CSV fetch only supports csv/xlsx outputs — the runner doesn't parse CSV
    // back into records to re-emit as JSON/NDJSON.
    if (ep.fetchFormat === 'csv') {
      const incompatible = ep.outputs.find((o) => o.format !== 'csv' && o.format !== 'xlsx');
      if (incompatible) {
        throw new Error(
          `endpoint "${ep.id}" uses fetchFormat "csv" but declares an incompatible output format "${incompatible.format}" — only "csv" and "xlsx" outputs work with CSV fetches`,
        );
      }
    }
  }

  // Workbook cross-field checks.
  const endpointIds = new Set(manifest.endpoints.map((e) => e.id));
  const endpointsReferencedByWorkbooks = new Set<string>();
  for (const wb of manifest.workbooks) {
    for (const sheet of wb.sheets) {
      endpointsReferencedByWorkbooks.add(sheet.endpoint);
    }
  }
  for (const ep of manifest.endpoints) {
    if (ep.outputs.length === 0 && !endpointsReferencedByWorkbooks.has(ep.id)) {
      throw new Error(
        `endpoint "${ep.id}" produces no output — declare at least one entry in "outputs" or reference it from a workbook sheet`,
      );
    }
  }
  const seenWorkbookFilenames = new Set<string>();
  for (const wb of manifest.workbooks) {
    if (seenWorkbookFilenames.has(wb.filename)) {
      throw new Error(`workbook filename "${wb.filename}" is declared more than once`);
    }
    seenWorkbookFilenames.add(wb.filename);

    const seenSheetNames = new Set<string>();
    for (const sheet of wb.sheets) {
      if (!endpointIds.has(sheet.endpoint)) {
        throw new Error(
          `workbook "${wb.filename}" sheet references endpoint "${sheet.endpoint}" which is not declared in manifest.endpoints`,
        );
      }
      const ep = manifest.endpoints.find((e) => e.id === sheet.endpoint)!;
      const resolved = sheet.name ?? ep.label;
      if (seenSheetNames.has(resolved)) {
        throw new Error(
          `workbook "${wb.filename}" has duplicate sheet name "${resolved}" — set "name" explicitly on each sheet to disambiguate`,
        );
      }
      seenSheetNames.add(resolved);
    }
  }
  return manifest;
}
