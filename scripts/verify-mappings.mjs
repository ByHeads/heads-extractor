#!/usr/bin/env node
/**
 * Dry-run-equivalent verification of bundle mapped types against real
 * CommerceOS sample data.
 *
 * For each bundle under `examples/<bundle>/` that ships a `sample-data/`
 * directory, this script:
 *   1. Loads each mapped-type JSON next to the bundle's manifest.
 *   2. Applies it to every record in the matching sample-data file using a
 *      local resolver that mirrors the CommerceOS `POST /v1/mapped-types/dry-run`
 *      behaviour for the selector subset our bundles use:
 *         - dot-paths (`foo/bar/baz`)
 *         - filter+first (`items~where(key=value)~first[/sub]`)
 *   3. Writes a real XLSX via `exceljs` using the same template
 *      (`composeWorkbook`) the runtime uses.
 *   4. Reads the XLSX back and asserts on a handful of known cell values
 *      from the sample data so a silent selector regression fails loudly.
 *
 * Run with: `pnpm verify-mappings` (or `node scripts/verify-mappings.mjs`).
 * Generated XLSX files land under `scripts/verify-mappings.out/`.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import url from 'node:url';
// exceljs lives under apps/desktop/node_modules — load it via the workspace
// package path so this script can run with just `node scripts/...`.
import ExcelJS from '../apps/desktop/node_modules/exceljs/excel.js';

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const outDir = path.join(__dirname, 'verify-mappings.out');

// ─────────────────────────────────────────────────────────────────────────────
// Resolver
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolve a single selector (one mapped-type body value) against a record.
 * Returns null when any step in the chain misses.
 *
 * The selector grammar we support, matching what our example bundles use:
 *   - `/`-separated segments (top-level path navigation)
 *   - Within a segment, `~where(k=v)` and `~first` may be chained as
 *     suffix operators: `vatSummationEntries~where(vatCode=25)~first`
 *   - Operators run left-to-right against the value produced by the
 *     preceding step.
 */
function resolveSelector(record, selector) {
  const segments = splitTopLevel(selector, '/');
  let cur = record;
  for (const seg of segments) {
    if (cur == null) return null;
    cur = applySegment(cur, seg);
  }
  return cur ?? null;
}

/** Split a string by `sep` at parenthesis-depth 0. */
function splitTopLevel(s, sep) {
  const out = [];
  let buf = '';
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === sep && depth === 0) {
      if (buf) out.push(buf);
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf) out.push(buf);
  return out;
}

function applySegment(cur, seg) {
  // A segment looks like "<field><~op1><~op2>...". Split on `~` at depth 0.
  const parts = splitTopLevel(seg, '~');
  if (parts.length === 0) return null;
  const head = parts[0];
  // Field navigation (skip empty head, which happens for leading `~op`).
  let next = cur;
  if (head !== '') {
    if (next == null || typeof next !== 'object') return null;
    next = next[head] ?? null;
  }
  for (let i = 1; i < parts.length; i++) {
    if (next == null) return null;
    next = applyOperator(next, parts[i]);
  }
  return next;
}

function applyOperator(cur, op) {
  if (op === 'first') {
    if (!Array.isArray(cur)) return null;
    return cur[0] ?? null;
  }
  if (op.startsWith('where(') && op.endsWith(')')) {
    if (!Array.isArray(cur)) return null;
    const pred = op.slice('where('.length, -1);
    const eq = pred.indexOf('=');
    if (eq < 0) return null;
    const key = pred.slice(0, eq);
    const want = pred.slice(eq + 1);
    return cur.filter((it) => looseEq(deepGet(it, key.split('/')), want));
  }
  return null;
}

function deepGet(obj, parts) {
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return null;
    cur = cur[p];
  }
  return cur ?? null;
}

/** Compare a JSON value to a string from a `~where(k=v)` predicate. */
function looseEq(actual, want) {
  if (actual == null) return false;
  // Numeric predicate: vatCode=25 should match number 25 or string "25".
  if (/^-?\d+(?:\.\d+)?$/.test(want)) {
    return Number(actual) === Number(want);
  }
  return String(actual) === want;
}

/** Apply a full mapped-type body (per-key form) to one record. */
function applyMappedType(record, body) {
  const out = {};
  for (const [key, sel] of Object.entries(body)) {
    out[key] = resolveSelector(record, sel);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// XLSX (mirrors `composeWorkbook` semantics)
// ─────────────────────────────────────────────────────────────────────────────

// Mirrors `applyAccountingNumberFormats` in `apps/desktop/src/main/excel.ts`
// so the generated workbooks reflect what the desktop runtime emits.
const COUNT_HEADER = /\b(count|opens|events|receipts)\b/i;
const AMOUNT_HEADER =
  /\b(amount|sales?|gross|net|vat|discount|tips?|difference|expected|declared|bank|cash|card|credit|payment|float|total|fee|charge|surcharge|deposit|returns?|refunds?|delivered|parked)\b|\b(in|out)$/i;
const DATE_HEADER = /\b(date|saved|issued|timestamp|at|start|end|period)\b/i;

async function writeWorkbook(xlsxPath, sheets) {
  const wb = new ExcelJS.Workbook();
  for (const { name, rows, docs } of sheets) {
    const ws = wb.addWorksheet(name);
    if (rows.length === 0) continue;
    const cols = Object.keys(rows[0]);
    ws.addRow(cols);
    for (const r of rows) ws.addRow(cols.map((c) => coerce(r[c])));
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    for (let i = 0; i < cols.length; i++) {
      const col = ws.getColumn(i + 1);
      const h = cols[i];
      if (COUNT_HEADER.test(h)) col.numFmt = '#,##0';
      else if (AMOUNT_HEADER.test(h)) col.numFmt = '#,##0.00;-#,##0.00';
      else if (DATE_HEADER.test(h)) col.numFmt = 'yyyy-mm-dd hh:mm:ss';
      if (docs && docs[h]) ws.getRow(1).getCell(i + 1).note = docs[h];
    }
  }
  await fs.mkdir(path.dirname(xlsxPath), { recursive: true });
  await wb.xlsx.writeFile(xlsxPath);
}

function coerce(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v)) return Number(v);
  return v;
}

async function readSheet(xlsxPath, sheetName) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsxPath);
  const ws = wb.getWorksheet(sheetName);
  if (!ws) throw new Error(`no sheet "${sheetName}" in ${xlsxPath}`);
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const arr = [];
    row.eachCell({ includeEmpty: true }, (cell) => arr.push(cell.value));
    rows.push(arr);
  });
  return rows;
}

// ─────────────────────────────────────────────────────────────────────────────
// Assertion helpers
// ─────────────────────────────────────────────────────────────────────────────

let failures = 0;
function check(label, actual, expected) {
  const ok = String(actual) === String(expected);
  console.log(
    `  ${ok ? '✓' : '✗'} ${label}: ${ok ? '' : `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`,
  );
  if (!ok) failures++;
  return ok;
}

// ─────────────────────────────────────────────────────────────────────────────
// Drivers
// ─────────────────────────────────────────────────────────────────────────────

async function loadMappedType(bundleDir, file) {
  const raw = await fs.readFile(path.join(bundleDir, file), 'utf-8');
  return JSON.parse(raw);
}

async function loadManifest(bundleDir) {
  const raw = await fs.readFile(path.join(bundleDir, 'manifest.json'), 'utf-8');
  return JSON.parse(raw);
}

function docsByName(manifest, name) {
  return manifest.mappedTypes?.find((m) => m.name === name)?.docs;
}

async function verifyZReports() {
  console.log('═══ z-reports ═══');
  const bundleDir = path.join(repoRoot, 'examples/z-reports');
  const records = JSON.parse(
    await fs.readFile(path.join(bundleDir, 'sample-data/z-reports.json'), 'utf-8'),
  );
  console.log(`  loaded ${records.length} sample records`);

  const manifest = await loadManifest(bundleDir);
  const summary = await loadMappedType(bundleDir, 'mapped-types/z-report-summary.json');
  const breakdown = await loadMappedType(bundleDir, 'mapped-types/z-report-breakdown.json');
  const summaryDocs = docsByName(manifest, 'com.heads.z-report-summary');
  const breakdownDocs = docsByName(manifest, 'com.heads.z-report-breakdown');

  const summaryRows = records.map((r) => applyMappedType(r, summary.body));
  const breakdownRows = records.map((r) => applyMappedType(r, breakdown.body));

  // Every column in the body should have a doc entry — the bundle ships
  // hover-help to accountants and a missing entry means a silent gap.
  for (const k of Object.keys(summary.body)) {
    check(`summary docs include "${k}"`, summaryDocs && k in summaryDocs, true);
  }
  for (const k of Object.keys(breakdown.body)) {
    check(`breakdown docs include "${k}"`, breakdownDocs && k in breakdownDocs, true);
  }

  // Sample assertions against the first record (FGSPZR0000000007).
  const r0 = summaryRows[0];
  check('summary[0] Z-report ID', r0['Z-report ID'], 'FGSPZR0000000007');
  check('summary[0] POS terminal', r0['POS terminal'], 'Giraffen');
  check('summary[0] Store', r0['Store'], 'Karlskrona, Amiralen');
  check('summary[0] Receipt count', r0['Receipt count'], '6');
  check('summary[0] Sales gross', r0['Sales gross'], '1995');
  check('summary[0] Net sales', r0['Net sales'], '1696');
  check('summary[0] Returns', r0['Returns'], '-299');

  // Accountant-friendly column order: Z-report ID is the first column, Issued
  // at second. Auditors keying off column index break otherwise.
  const summaryCols = Object.keys(summary.body);
  check('summary first column is Z-report ID', summaryCols[0], 'Z-report ID');
  check('summary second column is Issued at', summaryCols[1], 'Issued at');

  const b0 = breakdownRows[0];
  check('breakdown[0] VAT 25% net', b0['VAT 25% net'], '1356.8');
  check('breakdown[0] VAT 25% VAT', b0['VAT 25% VAT'], '339.2');
  check('breakdown[0] VAT 25% gross', b0['VAT 25% gross'], '1696');
  check('breakdown[0] Card in', b0['Card in'], '1696');
  check('breakdown[0] Store credit in', b0['Store credit in'], '849');
  check('breakdown[0] Store credit out', b0['Store credit out'], '849');
  check('breakdown[0] Cash in (no cash record)', b0['Cash in'], null);

  // Sample assertions against a record with multiple VAT rates (last record).
  const bN = breakdownRows.find((r) => r['Z-report ID'] === 'FGSPZR0000000010');
  if (bN) {
    check('breakdown[FGSPZR0000000010] VAT 0% net', bN['VAT 0% net'], '100');
    check('breakdown[FGSPZR0000000010] VAT 25% net', bN['VAT 25% net'], '558.4');
  }
  // Mock-payment columns should be gone after the accounting cleanup.
  check('breakdown has no Mock payment column', 'Mock payment in' in (b0 ?? {}), false);

  const xlsx = path.join(outDir, 'z-reports.xlsx');
  await writeWorkbook(xlsx, [
    { name: 'Summary', rows: summaryRows, docs: summaryDocs },
    { name: 'Breakdown', rows: breakdownRows, docs: breakdownDocs },
  ]);

  // Cell-note check: the generated XLSX should carry the doc string on the
  // header cell for at least one well-known column.
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsx);
  const idCell = wb.getWorksheet('Summary').getRow(1).getCell(1);
  check(
    'XLSX summary header[1] has a hover note',
    typeof idCell.note === 'string' && idCell.note.length > 20,
    true,
  );

  const xlsxSummary = await readSheet(xlsx, 'Summary');
  check('XLSX summary row count', xlsxSummary.length - 1, records.length);
  check('XLSX summary header[0]', xlsxSummary[0][0], 'Z-report ID');
  check(
    'XLSX summary header has all columns',
    xlsxSummary[0].length,
    Object.keys(summary.body).length,
  );
  console.log(`  wrote ${xlsx}`);
}

async function verifyCashRegister() {
  console.log('═══ cash-register-reports ═══');
  const bundleDir = path.join(repoRoot, 'examples/cash-register-reports');
  const records = JSON.parse(
    await fs.readFile(path.join(bundleDir, 'sample-data/cash-register-reports.json'), 'utf-8'),
  );
  console.log(`  loaded ${records.length} sample records`);

  const manifest = await loadManifest(bundleDir);
  const summary = await loadMappedType(bundleDir, 'mapped-types/cash-register-summary.json');
  const cash = await loadMappedType(bundleDir, 'mapped-types/cash-register-cash.json');
  const summaryDocs = docsByName(manifest, 'com.heads.cash-register-summary');
  const cashDocs = docsByName(manifest, 'com.heads.cash-register-cash');

  const summaryRows = records.map((r) => applyMappedType(r, summary.body));
  const cashRows = records.map((r) => applyMappedType(r, cash.body));

  for (const k of Object.keys(summary.body)) {
    check(`cr summary docs include "${k}"`, summaryDocs && k in summaryDocs, true);
  }
  for (const k of Object.keys(cash.body)) {
    check(`cr cash docs include "${k}"`, cashDocs && k in cashDocs, true);
  }

  const r0 = summaryRows[0];
  check('summary[0] Report ID', r0['Report ID'], 'LXICRR0000000001');
  check('summary[0] POS terminal', r0['POS terminal'], 'QS kasse web');
  check('summary[0] Store', r0['Store'], 'Storo storsenter');
  check('summary[0] Reported by', r0['Reported by'], 'Johan Johansson Qsystems');
  check('summary[0] Inspected by', r0['Inspected by'], 'Johan Johansson Qsystems');
  check('summary[0] Status', r0['Status'], 'inspected');
  check('summary[0] Last receipt ID', r0['Last receipt ID'], 'LXI00000000001');
  check('summary[0] Last receipt total', r0['Last receipt total'], '299');

  const c0 = cashRows[0];
  check('cash[0] NOK declared', c0['NOK declared'], '100');
  check('cash[0] NOK expected', c0['NOK expected'], '299');
  check('cash[0] NOK difference', c0['NOK difference'], '-199');
  check('cash[0] SEK declared (absent)', c0['SEK declared'], null);
  // Renamed "Leave" to "Float remaining" so accountants recognize the term.
  check('cash sheet uses Float remaining (not Leave)', c0['NOK float remaining'], '100');
  check('cash sheet has no NOK leave column', 'NOK leave' in (c0 ?? {}), false);

  const xlsx = path.join(outDir, 'cash-register-reports.xlsx');
  await writeWorkbook(xlsx, [
    { name: 'Summary', rows: summaryRows, docs: summaryDocs },
    { name: 'Cash', rows: cashRows, docs: cashDocs },
  ]);

  const xlsxSummary = await readSheet(xlsx, 'Summary');
  check('XLSX summary row count', xlsxSummary.length - 1, records.length);
  check('XLSX summary header[0]', xlsxSummary[0][0], 'Report ID');
  console.log(`  wrote ${xlsx}`);
}

// ─────────────────────────────────────────────────────────────────────────────

await verifyZReports();
await verifyCashRegister();

console.log();
if (failures > 0) {
  console.error(`✗ ${failures} assertion(s) failed.`);
  process.exit(1);
} else {
  console.log('✓ All assertions passed.');
}
