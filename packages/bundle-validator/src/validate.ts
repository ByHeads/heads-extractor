import {
  MANIFEST_FILENAME,
  MappedTypeDocument,
  parseManifest,
  type BundleManifest,
} from '@heads-extractor/bundle-schema';
import type { BundleSource } from './read.js';

export interface ValidationIssue {
  severity: 'error' | 'warning';
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  manifest?: BundleManifest;
  issues: ValidationIssue[];
}

export function validateBundle(source: BundleSource): ValidationResult {
  const issues: ValidationIssue[] = [];
  const manifestBytes = source.files.get(MANIFEST_FILENAME);
  if (!manifestBytes) {
    return {
      ok: false,
      issues: [{ severity: 'error', path: MANIFEST_FILENAME, message: 'missing manifest.json' }],
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(manifestBytes.toString('utf-8'));
  } catch (err) {
    return {
      ok: false,
      issues: [
        {
          severity: 'error',
          path: MANIFEST_FILENAME,
          message: `invalid JSON: ${(err as Error).message}`,
        },
      ],
    };
  }

  let manifest: BundleManifest;
  try {
    manifest = parseManifest(raw);
  } catch (err) {
    return {
      ok: false,
      issues: [{ severity: 'error', path: MANIFEST_FILENAME, message: (err as Error).message }],
    };
  }

  // Validate referenced mapped-type files.
  for (const mt of manifest.mappedTypes) {
    if (!mt.file) continue;
    const bytes = source.files.get(mt.file);
    if (!bytes) {
      issues.push({
        severity: 'error',
        path: mt.file,
        message: `mapped type "${mt.name}" references file "${mt.file}" which is not in the bundle`,
      });
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(bytes.toString('utf-8'));
    } catch (err) {
      issues.push({
        severity: 'error',
        path: mt.file,
        message: `invalid JSON: ${(err as Error).message}`,
      });
      continue;
    }
    const result = MappedTypeDocument.safeParse(parsed);
    if (!result.success) {
      issues.push({
        severity: 'error',
        path: mt.file,
        message: `mapped type body is invalid: ${result.error.issues
          .map((i) => `${i.path.join('.')} ${i.message}`)
          .join('; ')}`,
      });
      continue;
    }
    if (result.data.identifiers.mappedTypeName !== mt.name) {
      issues.push({
        severity: 'warning',
        path: mt.file,
        message: `identifiers.mappedTypeName "${result.data.identifiers.mappedTypeName}" does not match manifest name "${mt.name}"`,
      });
    }
    // Column-header readability: every key in a mapped-type body becomes
    // an Excel/CSV column header. Flag keys that look like code identifiers
    // (camelCase, snake_case, lowercase-starting) so bundle authors give
    // them human-readable labels like "Product name" instead.
    const bodyKeys = new Set<string>();
    for (const body of extractObjectBodies(result.data.body)) {
      for (const key of Object.keys(body)) {
        bodyKeys.add(key);
        if (isTechnicalKey(key)) {
          issues.push({
            severity: 'warning',
            path: mt.file,
            message: `column header "${key}" looks like a code identifier — Excel reads better with human-friendly names (e.g. "Product name")`,
          });
        }
      }
    }
    // When `docs` is present, every body key should have a description and
    // every doc key should map to a real column — otherwise the
    // hover-help in Excel drifts away from the actual export shape.
    if (mt.docs) {
      const docKeys = new Set(Object.keys(mt.docs));
      for (const key of bodyKeys) {
        if (!docKeys.has(key)) {
          issues.push({
            severity: 'warning',
            path: `mappedTypes/${mt.name}/docs`,
            message: `column "${key}" has no description in mappedTypes[].docs — Excel users will see no hover help for it`,
          });
        }
      }
      for (const key of docKeys) {
        if (!bodyKeys.has(key)) {
          issues.push({
            severity: 'warning',
            path: `mappedTypes/${mt.name}/docs`,
            message: `mappedTypes[].docs has an entry for "${key}" which is not a column in the mapped-type body`,
          });
        }
      }
    }
  }

  // Endpoints: warn for un-shipped mapped types, lint requires vs placeholders.
  const declaredMappedTypes = new Set(manifest.mappedTypes.map((m) => m.name));
  const declaredParams = new Set<string>();
  for (const p of manifest.parameters) {
    declaredParams.add(p.name);
    if (p.type === 'dateRange') {
      declaredParams.add(`${p.name}_from`);
      declaredParams.add(`${p.name}_to`);
    }
  }

  for (const ep of manifest.endpoints) {
    if (ep.mappedType && !declaredMappedTypes.has(ep.mappedType)) {
      issues.push({
        severity: 'warning',
        path: `endpoints/${ep.id}`,
        message: `mapped type "${ep.mappedType}" is not shipped with this bundle and is assumed to be pre-installed on the tenant`,
      });
    }
    // Selector lint: a path placeholder for a *required* parameter should
    // also be in `requires`. Optional parameters (including templated ones
    // that expand to "" when unset) are intentionally allowed to be absent.
    const placeholders = [...ep.path.matchAll(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g)].map((m) => m[1]!);
    const requiresSet = new Set(ep.requires);
    const requiredParamNames = new Set(
      manifest.parameters.filter((p) => p.required).map((p) => p.name),
    );
    for (const ph of placeholders) {
      if (declaredParams.has(ph) && requiredParamNames.has(ph) && !requiresSet.has(ph)) {
        issues.push({
          severity: 'warning',
          path: `endpoints/${ep.id}`,
          message: `path uses required parameter "${ph}" but it is not listed in endpoint.requires`,
        });
      }
    }
    // CSV passthrough ignores per-output CSV options — warn so bundle
    // authors don't expect a custom delimiter / encoding to take effect.
    if (ep.fetchFormat === 'csv') {
      for (const out of ep.outputs) {
        if (out.format === 'csv' && (out.delimiter !== ',' || out.encoding !== 'utf-8')) {
          issues.push({
            severity: 'warning',
            path: `endpoints/${ep.id}`,
            message: `fetchFormat "csv" writes the server response verbatim — the "${out.filename}" delimiter/encoding options will be ignored`,
          });
        }
      }
    }
  }

  const ok = issues.every((i) => i.severity !== 'error');
  return { ok, manifest, issues };
}

/**
 * Pull every plain-object body out of a mapped-type body, regardless of
 * whether the body is a single mapping or a pipeline that ends with one.
 * `"$first"` sentinels and non-object stages are skipped.
 */
function extractObjectBodies(body: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(body)) {
    return body.filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null);
  }
  if (body && typeof body === 'object') return [body as Record<string, unknown>];
  return [];
}

/**
 * Heuristic for "this looks like a code identifier rather than a display
 * label". Flags lowercase-starting keys, camelCase / PascalCase humps, and
 * snake_case / kebab-case names. Already-capitalized multi-word strings
 * with spaces ("Product name") pass.
 */
function isTechnicalKey(key: string): boolean {
  if (key.length === 0) return false;
  if (/^[a-z]/.test(key)) return true;
  if (/[a-z][A-Z]/.test(key)) return true;
  // snake_case / kebab-case: only suspicious when the whole key has NO
  // spaces. A multi-word English heading like "No-sale events" or
  // "Pay-out amount" contains a space and reads cleanly; a single
  // identifier like "first_sales_price" or "pay-out-count" does not.
  if (!key.includes(' ') && /[a-z][_-][a-z]/.test(key)) return true;
  return false;
}
