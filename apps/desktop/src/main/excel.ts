import ExcelJS from 'exceljs';
import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * Source data for one sheet inside a composed workbook. Either:
 *   - raw CSV text (typically the verbatim response of an `fetchFormat: 'csv'`
 *     endpoint), or
 *   - an in-memory array of records (used for json / ndjson endpoints).
 */
export type SheetSource =
  | { kind: 'csv'; csv: string; delimiter?: string }
  | { kind: 'records'; records: unknown[] };

export interface ComposeSheet {
  name: string;
  source: SheetSource;
  autoDetect?: boolean;
  includeHeader?: boolean;
  /**
   * Optional per-column documentation. Keys are column header strings; the
   * description is attached to the matching header cell as a hover note.
   */
  docs?: Record<string, string>;
}

/**
 * Compose any number of sheets into a single XLSX file via one exceljs
 * workbook. Each sheet's source is normalized to a row matrix using either
 * the embedded CSV parser or a key-flattening pass over records.
 */
export async function composeWorkbook(xlsxPath: string, sheets: ComposeSheet[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    const autoDetect = sheet.autoDetect ?? true;
    const includeHeader = sheet.includeHeader ?? true;
    const rows =
      sheet.source.kind === 'csv'
        ? parseCsv(sheet.source.csv, sheet.source.delimiter ?? ',')
        : recordsToRows(sheet.source.records);
    const ws = wb.addWorksheet(sheet.name);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const isHeader = i === 0 && includeHeader;
      ws.addRow(isHeader ? row : autoDetect ? row.map(coerce) : row);
    }
    applyDefaultTemplate(ws, includeHeader);
    if (includeHeader && sheet.docs) applyHeaderNotes(ws, sheet.docs);
  }
  await fs.mkdir(path.dirname(xlsxPath), { recursive: true });
  await wb.xlsx.writeFile(xlsxPath);
}

/**
 * Attach each per-column description from `docs` to the matching header
 * cell as an Excel "note" so users see the documentation when they hover
 * the header. Headers without a matching docs entry are left untouched.
 */
function applyHeaderNotes(ws: ExcelJS.Worksheet, docs: Record<string, string>): void {
  for (let i = 1; i <= ws.columnCount; i++) {
    const cell = ws.getRow(1).getCell(i);
    const header = cell.value;
    if (typeof header !== 'string') continue;
    const note = docs[header];
    if (note) cell.note = note;
  }
}

/**
 * House styling applied to every composed sheet: a bold, light-gray header
 * row that stays frozen on scroll, auto-fitted column widths derived from
 * each cell's rendered length (capped so a stray long string doesn't blow
 * out the layout), and a touch more vertical padding on the header.
 */
function applyDefaultTemplate(ws: ExcelJS.Worksheet, includeHeader: boolean): void {
  if (includeHeader && ws.rowCount >= 1) {
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: 'FF1F2937' } };
    header.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF2F4F7' },
    };
    header.alignment = { vertical: 'middle' };
    header.height = 22;
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    applyAccountingNumberFormats(ws);
  }
  autoFitColumns(ws);
}

/**
 * Accountants expect Excel exports to use consistent number formats:
 * money values as `#,##0.00` with thousands separators and two decimals,
 * counts as integer-only `#,##0`, and ISO timestamps to be recognized as
 * dates rather than strings. Match by header keyword. Count keywords are
 * checked first so "Receipt count" doesn't get formatted as currency.
 */
const COUNT_HEADER = /\b(count|opens|events|receipts)\b/i;
const AMOUNT_HEADER =
  /\b(amount|sales?|gross|net|vat|discount|tips?|difference|expected|declared|bank|cash|card|credit|payment|float|total|fee|charge|surcharge|deposit|returns?|refunds?|delivered|parked)\b|\b(in|out)$/i;
const DATE_HEADER = /\b(date|saved|issued|timestamp|at|start|end|period)\b/i;

function applyAccountingNumberFormats(ws: ExcelJS.Worksheet): void {
  for (let i = 1; i <= ws.columnCount; i++) {
    const col = ws.getColumn(i);
    const headerCell = ws.getRow(1).getCell(i).value;
    if (typeof headerCell !== 'string') continue;
    if (COUNT_HEADER.test(headerCell)) {
      col.numFmt = '#,##0';
    } else if (AMOUNT_HEADER.test(headerCell)) {
      col.numFmt = '#,##0.00;-#,##0.00';
    } else if (DATE_HEADER.test(headerCell)) {
      col.numFmt = 'yyyy-mm-dd hh:mm:ss';
    }
  }
}

const MIN_COL_WIDTH = 10;
const MAX_COL_WIDTH = 60;
/**
 * Excel column widths are denominated in average-digit widths. Since the
 * default font is proportional, a raw character count under-sizes columns
 * that contain caps, wide digits, or bold text. Multiply by this factor to
 * compensate before adding fixed padding.
 */
const PROPORTIONAL_FONT_FACTOR = 1.15;

function autoFitColumns(ws: ExcelJS.Worksheet): void {
  for (let i = 1; i <= ws.columnCount; i++) {
    const col = ws.getColumn(i);
    let maxLen = 0;
    col.eachCell({ includeEmpty: false }, (cell) => {
      const v = cell.value;
      let len: number;
      if (v == null) len = 0;
      else if (v instanceof Date) len = 11;
      else if (typeof v === 'number') len = String(v).length;
      else if (typeof v === 'boolean') len = 5;
      else len = String(v).length;
      if (len > maxLen) maxLen = len;
    });
    const computed = Math.ceil(maxLen * PROPORTIONAL_FONT_FACTOR) + 2;
    col.width = Math.min(Math.max(computed, MIN_COL_WIDTH), MAX_COL_WIDTH);
  }
}

/**
 * Convert a CSV file on disk to a single-sheet XLSX workbook. Thin wrapper
 * around `composeWorkbook` for the historical one-endpoint / one-file path.
 */
export async function csvToXlsx(
  csvPath: string,
  xlsxPath: string,
  opts: {
    sheetName?: string;
    delimiter?: string;
    autoDetect?: boolean;
    includeHeader?: boolean;
    docs?: Record<string, string>;
  } = {},
): Promise<void> {
  const csv = await fs.readFile(csvPath, 'utf-8');
  await composeWorkbook(xlsxPath, [
    {
      name: opts.sheetName ?? 'Sheet1',
      source: { kind: 'csv', csv, delimiter: opts.delimiter },
      autoDetect: opts.autoDetect,
      includeHeader: opts.includeHeader,
      docs: opts.docs,
    },
  ]);
}

/**
 * Flatten a list of records to a header row + value rows. Column order is
 * the union of keys in first-seen order — matches the runner's CSV writer.
 */
function recordsToRows(records: unknown[]): string[][] {
  const cols: string[] = [];
  const seen = new Set<string>();
  for (const r of records) {
    if (r && typeof r === 'object') {
      for (const k of Object.keys(r as Record<string, unknown>)) {
        if (!seen.has(k)) {
          seen.add(k);
          cols.push(k);
        }
      }
    }
  }
  const rows: string[][] = [cols];
  for (const r of records) {
    if (!r || typeof r !== 'object') continue;
    const obj = r as Record<string, unknown>;
    rows.push(cols.map((c) => formatScalar(obj[c])));
  }
  return rows;
}

function formatScalar(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v);
}

function coerce(cell: string): string | number | Date | boolean {
  if (cell === '') return '';
  if (/^-?\d+(\.\d+)?$/.test(cell)) {
    const n = Number(cell);
    if (Number.isFinite(n)) return n;
  }
  if (cell === 'true' || cell === 'false') return cell === 'true';
  // ISO-ish date detection
  if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/.test(cell)) {
    const d = new Date(cell);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return cell;
}

function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let cur: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cur.push(field);
      field = '';
    } else if (ch === '\n') {
      cur.push(field);
      rows.push(cur);
      cur = [];
      field = '';
    } else if (ch === '\r') {
      // skip; \n will handle row break
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || cur.length > 0) {
    cur.push(field);
    rows.push(cur);
  }
  return rows;
}
