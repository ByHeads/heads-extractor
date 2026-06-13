import { z } from 'zod';

export const CsvOutput = z.object({
  format: z.literal('csv'),
  filename: z.string().min(1),
  delimiter: z.enum([',', ';', '\t', '|']).default(','),
  quote: z.string().length(1).default('"'),
  includeHeader: z.boolean().default(true),
  encoding: z.enum(['utf-8', 'utf-8-bom', 'latin1', 'windows-1252']).default('utf-8'),
  lineEnding: z.enum(['lf', 'crlf']).default('crlf'),
});
export type CsvOutput = z.infer<typeof CsvOutput>;

export const ExcelOutput = z.object({
  format: z.literal('xlsx'),
  filename: z.string().min(1),
  sheetName: z.string().default('Sheet1'),
  includeHeader: z.boolean().default(true),
  /** When true, the renderer-side converter will treat string cells that parse as numbers/dates as their native types. */
  autoDetectTypes: z.boolean().default(true),
});
export type ExcelOutput = z.infer<typeof ExcelOutput>;

export const NdjsonOutput = z.object({
  format: z.literal('ndjson'),
  filename: z.string().min(1),
});
export type NdjsonOutput = z.infer<typeof NdjsonOutput>;

export const JsonOutput = z.object({
  format: z.literal('json'),
  filename: z.string().min(1),
  pretty: z.boolean().default(true),
});
export type JsonOutput = z.infer<typeof JsonOutput>;

export const OutputFormat = z.discriminatedUnion('format', [
  CsvOutput,
  ExcelOutput,
  NdjsonOutput,
  JsonOutput,
]);
export type OutputFormat = z.infer<typeof OutputFormat>;
