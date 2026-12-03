// Builds data/paymentTemplates.json — the "Add from Payment Templates" set
// in Template Settings › All Marketplaces — from the sample reports in the
// admin panel's `payment tamplate/` folder:
//
//   node --import ./tests/register.mjs scripts/build-payment-templates.mjs [folder]
//
// (folder defaults to ../../payment tamplate, the admin panel's copy). Every
// sheet is read with the SAME extractSheetHeaders the Upload File button
// uses, with the Header Row / Value Row each report needs (the SPEC below) —
// so a file built here is exactly what "Upload File → Save All Sheets" would
// save, and a real upload of that report parses the same way on the
// dashboard. Only header names, formulas and column letters are kept —
// never sample values (they hold real orders / customers).
//
// Amazon has no sample report in the folder, only the admins' own Header Id
// lists (column A = the header, column B = its id): its headers come from
// those, and its rows stay on auto-detect.
//
// The Flipkart and Myntra id lists (FK FILE.xlsx, MYN FILE-1.xlsx) are used
// to CHECK the result: any header in a list but not read from the report
// (or the other way round) is printed.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readWorkbook, sheetBase, orientSheet, cleanCell } from '@/lib/sheet/sheetLayout';
import { extractSheetHeaders } from '@/lib/sheet/sheetHeaders';
import { splitHeaderNote } from '@/lib/sheet/headerNote';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folder = path.resolve(process.argv[2] || path.join(root, '..', '..', 'payment tamplate'));
const out = path.join(root, 'data', 'paymentTemplates.json');

// sheets: { [sheet name]: { skip, header: [rows], value: 'N-end' } } —
// a sheet not listed is read on auto-detect.
const SPEC = [
  {
    name: 'Meesho', code: 'MS', files: [
      {
        label: 'Payment File', kind: 'payment', file: /^MEESHO .*\/PAYMENT .*\.xlsx$/i,
        description: 'Meesho Payment & Ads report (.xlsx). Order Payments and Ads Cost: header row 2, row 3 is Meesho’s own formula row (A, B, G = - (B + C) * F …), data from row 4. The Disclaimer sheet is skipped.',
        sheets: {
          Disclaimer: { skip: true },
          'Order Payments': { header: [2], value: '4-end' },
          'Ads Cost': { header: [2], value: '4-end' },
          'Referral Payments': { header: [2], value: '4-end' },
          'Compensation and Recovery': { header: [2], value: '4-end' },
        },
      },
      {
        label: 'Order File', kind: 'order', file: /^MEESHO .*\/Orders_.*\.csv$/i,
        description: 'Meesho Orders report (.csv) — one row per sub order, header row 1.',
      },
    ],
  },
  {
    name: 'Flipkart', code: 'FL', files: [
      {
        label: 'Payment File', kind: 'payment', file: /^FLIPKART .*\/SETTLED .*\.xlsx$/i,
        description: 'Flipkart Settled Transactions report (.xlsx). Orders sheet: two header rows (2 and 3, e.g. “Sale Amount › Total (Rs.)”), data from row 4. Every other sheet: header row 2, data from row 3. Flipkart writes its formulas inside the header (= SUM(J:R) — J, R are column letters). Report Help and Summary sheets are skipped.',
        sheets: {
          'Report Help': { skip: true },
          'Summary of report': { skip: true },
          Orders: { header: [2, 3], value: '4-end' },
          '*': { header: [2], value: '3-end' },
        },
      },
      {
        label: 'Order File', kind: 'order', file: /^FLIPKART .*\/ORDER REPORT\.xlsx$/i,
        description: 'Flipkart Orders report (.xlsx) — Orders sheet, header row 1. The Help sheet is skipped.',
        sheets: { Help: { skip: true } },
      },
    ],
  },
  {
    name: 'Myntra', code: 'MYN', files: [
      { label: 'Order File', kind: 'order', file: /^MYNTRA .*\/Seller_Orders_Report_.*\.csv$/i, description: 'Myntra Seller Orders report (.csv), header row 1.' },
      { label: 'Return File', kind: 'aux', file: /^MYNTRA .*\/Seller_Returns_Report_.*\.csv$/i, description: 'Myntra Seller Returns report (.csv), header row 1.' },
      { label: 'Return Delivery File', kind: 'aux', file: /^MYNTRA .*\/Return_Delivery_Report_.*\.csv$/i, description: 'Myntra Return Delivery report (.csv), header row 1.' },
    ],
  },
  {
    name: 'Amazon', code: 'AMA', files: [
      {
        label: 'Payment File', kind: 'payment', idList: /^AMAZON\/Payments\/.*\.csv$/i,
        description: 'Amazon Payments (date range) report (.csv). Headers come from the AMA-Payment Header Id list — there is no sample report yet, so rows are auto-detected on upload.',
      },
      {
        label: 'GST B2C File', kind: 'aux', idList: /^AMAZON\/GST_B2C\/.*\.csv$/i,
        description: 'Amazon GST B2C (MTR) report (.csv). Headers come from the AMA-GST_B2C Header Id list; rows are auto-detected on upload.',
      },
    ],
  },
];

// Id lists only used to check what was read: [file pattern, sheet → [spec file label, sheet]].
const CHECKS = [
  { list: /^FLIPKART .*\/FK FILE\.xlsx$/i, marketplace: 'Flipkart', sheets: { ORDERS: ['Payment File', 'Orders'], Order: ['Order File', 'Orders'], '*': ['Payment File', null] } },
  { list: /^MYNTRA .*\/MYN FILE-1\.xlsx$/i, marketplace: 'Myntra', sheets: { Seller_Orders_Report_70436_2026: ['Order File'], Seller_Returns_Report_70436_202: ['Return File'], Return_Delivery_Report_70436_20: ['Return Delivery File'] } },
];

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const p = path.join(dir, d.name);
  return d.isDirectory() ? walk(p) : d.name.startsWith('~$') ? [] : [p];
});
const files = walk(folder).map((p) => ({ abs: p, rel: path.relative(folder, p).split(path.sep).join('/') }));
const find = (re) => {
  const hit = files.filter((f) => re.test(f.rel));
  if (hit.length !== 1) throw new Error(`${re}: expected one file in ${folder}, found ${hit.length}`);
  return hit[0];
};
const workbook = (f) => {
  const buf = readFileSync(f.abs);
  return readWorkbook(new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)), f.rel);
};

// One sheet, read like SheetHeadersUploader's "Save All Sheets" saves it.
function readSheet(wb, name, s = {}) {
  const base = sheetBase(wb.Sheets[name], wb);
  const sheet = { name, base, oriented: { row: orientSheet(base, 'row') } };
  const r = extractSheetHeaders(sheet, { orientation: 'row', headerIndexes: s.header || null, valueSpec: s.value || '' }, null);
  return {
    name,
    include: !s.skip,
    orientation: 'row',
    headerIndex: r.headerIndexes[0] ?? null,
    headerIndexes: r.headerIndexes,
    headerIndexAuto: !s.header?.length,
    valueSpec: s.value && r.valueSpecOk ? s.value : '',
    valueFrom: r.valueFrom,
    valueTo: r.valueTo,
    headers: r.headers,
    dataCount: r.dataCount,
    formulas: r.formulas,
    formulaRows: r.formulaRows,
    cells: r.cells,
  };
}

// An id list's column A (the header names), in order.
function idListHeaders(wb, name) {
  const base = sheetBase(wb.Sheets[name], wb);
  return base.matrix.map((l) => cleanCell(l?.[0])).filter(Boolean);
}

const built = SPEC.map((mp) => ({
  name: mp.name,
  code: mp.code,
  files: mp.files.map((spec) => {
    let sheets;
    let sourceFileName;
    if (spec.idList) {
      const f = find(spec.idList);
      const wb = workbook(f);
      const headers = idListHeaders(wb, wb.SheetNames[0]);
      sourceFileName = '';
      sheets = [{
        name: 'Sheet1', include: true, orientation: 'row', headerIndex: null, headerIndexes: [], headerIndexAuto: true,
        valueSpec: '', valueFrom: null, valueTo: null, headers, dataCount: 0, formulas: {}, formulaRows: [], cells: {},
      }];
    } else {
      const f = find(spec.file);
      const wb = workbook(f);
      sourceFileName = path.basename(f.rel);
      sheets = wb.SheetNames.map((name) => readSheet(wb, name, spec.sheets?.[name] || spec.sheets?.['*'] || {}));
    }
    const included = sheets.filter((s) => s.include);
    return {
      label: spec.label,
      kind: spec.kind,
      description: spec.description,
      sourceFileName,
      sheetNameHint: included[0]?.name || '',
      sheets,
      extractedHeaders: included.flatMap((s) => s.headers),
    };
  }),
}));

// ── check against the admins' own id lists ──────────────────────────────────
const norm = (h) => splitHeaderNote(h).label.toLowerCase().replace(/\s*›\s*/g, '-');
let problems = 0;
for (const check of CHECKS) {
  const f = find(check.list);
  const wb = workbook(f);
  const mp = built.find((m) => m.name === check.marketplace);
  for (const listSheet of wb.SheetNames) {
    const [fileLabel, sheetName = listSheet] = check.sheets[listSheet] || check.sheets['*'];
    const file = mp.files.find((x) => x.label === fileLabel);
    const read = file?.sheets.find((s) => s.include && (sheetName ? s.name === sheetName : s.name === listSheet))
      || (file?.sheets.filter((s) => s.include).length === 1 ? file.sheets.find((s) => s.include) : null);
    // A two-column id list row ("Sale Amount" | "Total (Rs.)") is one two-line header.
    const base = sheetBase(wb.Sheets[listSheet], wb);
    const expected = [];
    let group = '';
    for (const l of base.matrix) {
      const a = cleanCell(l?.[0]);
      const b = l.length > 2 ? cleanCell(l?.[1]) : '';
      if (a) group = a;
      if (b) expected.push(`${a || group} › ${b}`);
      else if (a) expected.push(a);
    }
    const got = new Set((read?.headers || []).map(norm));
    const want = new Set(expected.map(norm));
    const missing = expected.filter((h) => !got.has(norm(h)));
    const extra = (read?.headers || []).filter((h) => !want.has(norm(h)));
    const where = `${check.marketplace} › ${fileLabel} › ${read?.name ?? '(no sheet)'}`;
    if (!read) { problems += 1; console.log(`✗ ${where}: no read sheet for id list sheet "${listSheet}"`); continue; }
    if (missing.length || extra.length) {
      problems += 1;
      console.log(`✗ ${where} vs id list "${listSheet}": ${missing.length} only in the list, ${extra.length} only in the report`);
      if (missing.length) console.log('    only in list:', missing.join(' | '));
      if (extra.length) console.log('    only in report:', extra.join(' | '));
    } else {
      console.log(`✓ ${where}: all ${expected.length} headers match id list "${listSheet}"`);
    }
  }
}

writeFileSync(out, `${JSON.stringify({ source: 'payment tamplate/', marketplaces: built }, null, 1)}\n`);
for (const m of built) {
  for (const f of m.files) {
    const read = f.sheets.filter((s) => s.include);
    const formulas = read.reduce((n, s) => n + Object.keys(s.formulas).length, 0);
    console.log(`${m.name} › ${f.label}: ${read.length} sheet(s), ${f.extractedHeaders.length} headers, ${formulas} formula rows${f.sourceFileName ? ` — ${f.sourceFileName}` : ''}`);
  }
}
console.log(`\nWrote ${path.relative(root, out)}${problems ? ` — ${problems} id list difference(s) above` : ''}`);
