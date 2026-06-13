import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { composeWorkbook, csvToXlsx } from './excel.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'excel-test-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

async function readSheet(xlsxPath: string, sheetName = 'Sheet1'): Promise<unknown[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsxPath);
  const ws = wb.getWorksheet(sheetName);
  if (!ws) throw new Error(`no sheet "${sheetName}"`);
  const rows: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const arr: unknown[] = [];
    row.eachCell({ includeEmpty: true }, (cell) => arr.push(cell.value));
    rows.push(arr);
  });
  return rows;
}

describe('csvToXlsx', () => {
  it('round-trips a simple CSV with header + rows', async () => {
    const csv = path.join(tmp, 'in.csv');
    const xlsx = path.join(tmp, 'out.xlsx');
    await fs.writeFile(csv, 'name,age\nAlice,30\nBob,25\n');
    await csvToXlsx(csv, xlsx);
    const rows = await readSheet(xlsx);
    expect(rows[0]).toEqual(['name', 'age']);
    expect(rows[1]).toEqual(['Alice', 30]);
    expect(rows[2]).toEqual(['Bob', 25]);
  });

  it('coerces ISO dates when autoDetect is on (default)', async () => {
    const csv = path.join(tmp, 'in.csv');
    const xlsx = path.join(tmp, 'out.xlsx');
    await fs.writeFile(csv, 'when\n2026-01-15\n');
    await csvToXlsx(csv, xlsx);
    const rows = await readSheet(xlsx);
    expect(rows[1]?.[0]).toBeInstanceOf(Date);
  });

  it('keeps strings as strings when autoDetect is off', async () => {
    const csv = path.join(tmp, 'in.csv');
    const xlsx = path.join(tmp, 'out.xlsx');
    await fs.writeFile(csv, 'amount\n42.5\n');
    await csvToXlsx(csv, xlsx, { autoDetect: false });
    const rows = await readSheet(xlsx);
    expect(rows[1]?.[0]).toBe('42.5');
  });

  it('respects custom delimiter and sheet name', async () => {
    const csv = path.join(tmp, 'in.csv');
    const xlsx = path.join(tmp, 'out.xlsx');
    await fs.writeFile(csv, 'a;b\n1;2\n');
    await csvToXlsx(csv, xlsx, { delimiter: ';', sheetName: 'Custom' });
    const rows = await readSheet(xlsx, 'Custom');
    expect(rows[0]).toEqual(['a', 'b']);
    expect(rows[1]).toEqual([1, 2]);
  });

  it('handles quoted fields containing the delimiter', async () => {
    const csv = path.join(tmp, 'in.csv');
    const xlsx = path.join(tmp, 'out.xlsx');
    await fs.writeFile(csv, 'name,note\n"Doe, John","has, commas"\n');
    await csvToXlsx(csv, xlsx);
    const rows = await readSheet(xlsx);
    expect(rows[1]).toEqual(['Doe, John', 'has, commas']);
  });
});

describe('composeWorkbook', () => {
  it('writes multiple sheets into a single workbook from mixed sources', async () => {
    const xlsx = path.join(tmp, 'multi.xlsx');
    await composeWorkbook(xlsx, [
      {
        name: 'Products',
        source: { kind: 'csv', csv: 'name,price\nEspresso,149\nFilters,49\n' },
      },
      {
        name: 'Groups',
        source: {
          kind: 'records',
          records: [
            { id: 'beverages', name: 'Beverages' },
            { id: 'accessories', name: 'Accessories' },
          ],
        },
      },
    ]);
    const products = await readSheet(xlsx, 'Products');
    expect(products[0]).toEqual(['name', 'price']);
    expect(products[1]).toEqual(['Espresso', 149]);
    expect(products[2]).toEqual(['Filters', 49]);
    const groups = await readSheet(xlsx, 'Groups');
    expect(groups[0]).toEqual(['id', 'name']);
    expect(groups[1]).toEqual(['beverages', 'Beverages']);
    expect(groups[2]).toEqual(['accessories', 'Accessories']);
  });

  it('applies the default template: frozen bold header, fill, auto-fit columns', async () => {
    const xlsx = path.join(tmp, 'template.xlsx');
    await composeWorkbook(xlsx, [
      {
        name: 'Catalog',
        source: {
          kind: 'csv',
          csv: 'Product name,Price\nLong product name here,149\nShort,49\n',
        },
      },
    ]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(xlsx);
    const ws = wb.getWorksheet('Catalog')!;
    expect(ws.views?.[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    const header = ws.getRow(1);
    expect(header.font?.bold).toBe(true);
    const headerFill = header.fill as ExcelJS.FillPattern | undefined;
    expect(headerFill?.fgColor?.argb).toBe('FFF2F4F7');
    expect(header.height).toBeGreaterThan(20);
    // Column 1 should be wider than column 2 because its data is longer.
    const w1 = ws.getColumn(1).width!;
    const w2 = ws.getColumn(2).width!;
    expect(w1).toBeGreaterThan(w2);
    expect(w1).toBeLessThanOrEqual(60);
  });

  it('attaches per-column documentation as header-cell notes', async () => {
    const xlsx = path.join(tmp, 'docs.xlsx');
    await composeWorkbook(xlsx, [
      {
        name: 'Z',
        source: { kind: 'csv', csv: 'Z-report ID,Sales gross\nR1,1995\n' },
        docs: {
          'Z-report ID': 'Sequential identifier per terminal — must be gap-free per SKVFS 2014:9.',
          'Sales gross': 'Total sale amount including VAT.',
        },
      },
    ]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(xlsx);
    const ws = wb.getWorksheet('Z')!;
    const idNote = ws.getRow(1).getCell(1).note;
    const grossNote = ws.getRow(1).getCell(2).note;
    expect(typeof idNote === 'string' ? idNote : '').toMatch(/SKVFS/);
    expect(typeof grossNote === 'string' ? grossNote : '').toMatch(/including VAT/);
  });

  it('formats accounting-style columns: amounts, counts, and dates', async () => {
    const xlsx = path.join(tmp, 'accounting.xlsx');
    await composeWorkbook(xlsx, [
      {
        name: 'Z',
        source: {
          kind: 'csv',
          csv: 'Z-report ID,Issued at,Receipt count,Sales gross,VAT 25% net\nR1,2026-01-15T10:00:00Z,12,1995.00,1356.80\n',
        },
      },
    ]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(xlsx);
    const ws = wb.getWorksheet('Z')!;
    // Z-report ID is a plain string — no numFmt.
    expect(ws.getColumn(1).numFmt).toBeFalsy();
    // "Issued at" is a date.
    expect(ws.getColumn(2).numFmt).toBe('yyyy-mm-dd hh:mm:ss');
    // "Receipt count" gets the integer-with-thousands format.
    expect(ws.getColumn(3).numFmt).toBe('#,##0');
    // "Sales gross" and VAT amounts get the currency format.
    expect(ws.getColumn(4).numFmt).toBe('#,##0.00;-#,##0.00');
    expect(ws.getColumn(5).numFmt).toBe('#,##0.00;-#,##0.00');
  });

  it('respects per-sheet autoDetect and includeHeader overrides', async () => {
    const xlsx = path.join(tmp, 'opts.xlsx');
    await composeWorkbook(xlsx, [
      {
        name: 'AsStrings',
        source: { kind: 'csv', csv: 'amount\n42.5\n' },
        autoDetect: false,
      },
      {
        name: 'NoHeader',
        source: { kind: 'csv', csv: '10,20\n1,2\n' },
        includeHeader: false,
      },
    ]);
    const strings = await readSheet(xlsx, 'AsStrings');
    expect(strings[1]?.[0]).toBe('42.5');
    const noHeader = await readSheet(xlsx, 'NoHeader');
    // Both rows coerced because nothing is treated as a header.
    expect(noHeader[0]).toEqual([10, 20]);
    expect(noHeader[1]).toEqual([1, 2]);
  });
});
