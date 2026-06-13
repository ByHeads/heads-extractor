import { z } from 'zod';

/**
 * One sheet inside a workbook. References an endpoint by id; the runtime
 * fetches that endpoint once and feeds its rows into the sheet.
 *
 *   - `name`            — sheet tab label. Defaults to the endpoint's `label`.
 *   - `autoDetectTypes` — overrides the workbook-level default.
 *   - `includeHeader`   — overrides the workbook-level default.
 */
export const Sheet = z.object({
  endpoint: z.string().min(1),
  name: z.string().min(1).optional(),
  autoDetectTypes: z.boolean().optional(),
  includeHeader: z.boolean().optional(),
});
export type Sheet = z.infer<typeof Sheet>;

/**
 * A multi-sheet XLSX file composed from several endpoints. Each entry in
 * `sheets` becomes one tab in the resulting workbook.
 *
 * Workbooks live at the manifest root (not under endpoints) because a single
 * file's contents fan in from multiple sources.
 */
export const Workbook = z.object({
  filename: z
    .string()
    .min(1)
    .regex(/\.xlsx$/i, { message: 'workbook filename must end in .xlsx' }),
  sheets: z.array(Sheet).min(1),
  autoDetectTypes: z.boolean().default(true),
  includeHeader: z.boolean().default(true),
});
export type Workbook = z.infer<typeof Workbook>;
