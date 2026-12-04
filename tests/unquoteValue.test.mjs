import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { unquoteValue } from '../data/platforms/canonical.js';
import { parseAllTabs } from '../lib/sheet/parseWorkbook.js';
import { readAdsLines } from '../lib/profitLoss/adsLedger.js';

// Every value read from an uploaded file loses the quote marks an export
// wrapped it in — """X""" → X (data/platforms/canonical.js unquoteValue).

test('quote marks at both ends come off', () => {
  assert.equal(unquoteValue('"""Freelax Round Neck Women Blouse"""'), 'Freelax Round Neck Women Blouse');
  assert.equal(unquoteValue('"""SKU:HOC-10951-White-Free.LT"""'), 'SKU:HOC-10951-White-Free.LT');
  assert.equal(unquoteValue(' """ 499.00 """ '), '499.00');
  assert.equal(unquoteValue('""X""'), 'X');
  assert.equal(unquoteValue('"Red"'), 'Red'); // one pair, nothing else inside
  assert.equal(unquoteValue('"""TV 32"" LED"""'), 'TV 32" LED'); // a "" inside is one "
  assert.equal(unquoteValue('""'), ''); // nothing but quote marks → blank
  assert.equal(unquoteValue('""""""'), '');
});

test('a value that isn\'t wrapped is left exactly as it is', () => {
  assert.equal(unquoteValue('TV-32"'), 'TV-32"'); // an inch mark at the end
  assert.equal(unquoteValue('"Best" Shirt'), '"Best" Shirt'); // quote at one end only
  assert.equal(unquoteValue('"A" and "B"'), '"A" and "B"'); // one pair, but more quote marks inside
  assert.equal(unquoteValue('"'), '"'); // a lone quote mark (a ditto mark)
  assert.equal(unquoteValue('OD338100125779306100'), 'OD338100125779306100');
  assert.equal(unquoteValue('  plain  '), '  plain  '); // no quote marks — not even trimmed here
  assert.equal(unquoteValue(499), 499);
  assert.equal(unquoteValue(null), null);
  assert.equal(unquoteValue(''), '');
});

const xlsxFile = (name, sheets) => {
  const wb = XLSX.utils.book_new();
  for (const [sheet, lines] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lines), sheet);
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return { name, arrayBuffer: async () => buf };
};

test('an uploaded workbook\'s values come out clean — every column', async () => {
  const file = xlsxFile('ORDER REPORT.xlsx', {
    Orders: [
      ['order_id', 'sku', 'product_title', 'quantity', 'note'],
      ['OD1', '"""SKU:HOC-10951-White-Free.LT"""', '"""Freelax Round Neck Women Blouse"""', 1, 'TV-32"'],
      ['OD2', '"""SKU:16872-BLK-4B30"""', '"""Cotton Saree"""', '"""2"""', ''],
    ],
  });
  const wb = await parseAllTabs(file, null);
  const rows = wb.byTab.Orders.rows;
  assert.deepEqual(rows.map((r) => r.product_title), ['Freelax Round Neck Women Blouse', 'Cotton Saree']);
  assert.deepEqual(rows.map((r) => r.sku), ['SKU:HOC-10951-White-Free.LT', 'SKU:16872-BLK-4B30']); // "SKU:" goes when it's read as the SKU (cleanSku)
  assert.deepEqual(rows.map((r) => r.quantity), [1, '2']);
  assert.equal(rows[0].note, 'TV-32"');
  assert.deepEqual(wb.byTab.Orders.headerRow, ['order_id', 'sku', 'product_title', 'quantity', 'note']);
});

test('an Ads tab read straight off the file comes out clean too', () => {
  const lines = [
    ['Deduction Duration', 'Deduction Date', 'Campaign ID', 'Total Ads Cost'],
    ['"""2026-07-01"""', '"""2026-07-03"""', '"""C-77"""', '"""120.50"""'],
  ];
  const [line] = readAdsLines(lines);
  assert.equal(line.spendDate, '2026-07-01');
  assert.equal(line.deductDate, '2026-07-03');
  assert.equal(line.campaignId, 'C-77');
  assert.equal(line.total, 120.5);
});
