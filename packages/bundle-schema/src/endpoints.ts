import { z } from 'zod';
import { OutputFormat } from './outputs.js';

/**
 * Wire format the bundle wants from CommerceOS. The runtime maps this to an
 * `Accept` header:
 *
 *   - `json`   → `Accept: application/json` — small collections, single record
 *   - `ndjson` → `Accept: application/x-ndjson` — streamed records
 *   - `csv`    → `Accept: text/csv` — server-side CSV serialization
 *
 * When `fetchFormat: 'csv'` is used the runtime writes the response bytes
 * straight to a CSV output (or runs them through the CSV→XLSX converter).
 * `json` and `ndjson` outputs are not supported in that mode — the runtime
 * does not parse CSV.
 */
export const FetchFormat = z.enum(['json', 'ndjson', 'csv']);
export type FetchFormat = z.infer<typeof FetchFormat>;

/**
 * An endpoint describes one fetch operation. The `path` is appended to the
 * tenant base URL and supports `{parameterName}` substitution against the
 * bundle's parameter values.
 *
 * `mappedType` references either a mapped type that ships with the bundle
 * (under `mapped-types/<name>.json`) or one that is already installed on
 * the tenant. The runtime applies it via the `~map(<mappedType>)` operator.
 */
export const Endpoint = z.object({
  id: z
    .string()
    .min(1)
    .regex(/^[a-zA-Z0-9_-]+$/),
  label: z.string().min(1),
  description: z.string().optional(),
  method: z.enum(['GET']).default('GET'),
  path: z.string().min(1),
  query: z.record(z.string()).optional(),
  headers: z.record(z.string()).optional(),
  mappedType: z.string().optional(),
  /** Wire format requested from CommerceOS. Defaults to `json`. */
  fetchFormat: FetchFormat.default('json'),
  /** Parameter names this endpoint requires; must reference declared bundle parameters. */
  requires: z.array(z.string()).default([]),
  /**
   * Per-endpoint outputs. Can be empty when the endpoint only contributes
   * sheets to one or more `workbooks` declared at the manifest root — the
   * cross-field check requires every endpoint to be consumed somehow.
   */
  outputs: z.array(OutputFormat).default([]),
});
export type Endpoint = z.infer<typeof Endpoint>;
