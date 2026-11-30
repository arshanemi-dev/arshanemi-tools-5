import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCategoriesWorkbook, mappingTableModel } from '../lib/sheet/mappingWorkbook.js';

// Template Settings › Header › Download Categories: the mapping table as
// Excel — Mapped / Unmapped, a column per category and per marketplace.

const GROUPS = [
  { id: 'grp_general', name: 'General', kind: 'general' },
  { id: 'grp_final', name: 'Final', kind: 'custom' },
  { id: 'grp_fix', name: 'Fix', kind: 'custom' },
];
const h = (id, name, createdAt, extra = {}) => ({ id, name, createdAt, ...extra });
const HEADERS = [
  h('hdr_order', 'Order Id', '2026-01-01'),
  h('hdr_sale', 'Sale Amount', '2026-01-02', { fromHeaders: ['hdr_gross'] }),
  h('hdr_gross', 'Gross', '2026-01-03'),
  h('hdr_fee', 'Fee', '2026-01-04'),
  h('hdr_tax', 'Tax', '2026-01-05'),
];
// Sale Amount, Gross → Final; Fee → Fix; Order Id, Tax → General.
const HEADER_GROUPS = { groups: GROUPS, members: { hdr_sale: 'grp_final', hdr_gross: 'grp_final', hdr_fee: 'grp_fix' } };
const MARKETPLACES = [{
  id: 'mp_meesho',
  marketplaceName: 'Meesho',
  createdAt: '2026-01-01',
  config: {
    fileSlots: [{
      id: 'slot_orders',
      label: 'Orders',
      sheets: [{ name: 'Sheet1', headers: ['Sub Order No', 'Final Price', 'Commission', 'Size'] }],
      mappings: [
        { headerId: 'hdr_order', sheetHeader: 'Sub Order No', sheet: 'Sheet1' },
        { headerId: 'hdr_sale', sheetHeader: 'Final Price', sheet: 'Sheet1' },
        { headerId: 'hdr_fee', sheetHeader: 'Commission', sheet: 'Sheet1' },
      ],
    }],
  },
}];
const base = { headers: HEADERS, marketplaces: MARKETPLACES, headerGroups: HEADER_GROUPS };

test('all categories: Mapped rows show their own header in their category column', () => {
  const m = mappingTableModel({ ...base, groups: GROUPS });
  assert.equal(m.heads.length, 1 + 3 + 1);
  assert.match(m.heads[1], /^Our Headers \(General\)/);
  assert.match(m.heads[4], /^Meesho · 1 unmapped/);
  assert.deepEqual(m.mapped.map((r) => r.header), ['Order Id', 'Sale Amount', 'Fee']);
  const sale = m.mapped.find((r) => r.header === 'Sale Amount');
  assert.deepEqual(sale.ours, [[], ['Sale Amount', 'Gross'], []]); // General, Final, Fix
  assert.equal(sale.marketplaces[0].length, 1);
  assert.match(sale.marketplaces[0][0], /Final Price$/);
  assert.deepEqual(m.mapped.find((r) => r.header === 'Fee').ours, [[], [], ['Fee']]);
});

test('all categories: Unmapped never repeats a mapped header', () => {
  const m = mappingTableModel({ ...base, groups: GROUPS });
  assert.deepEqual(m.unmapped.header, ['Tax']); // Gross is merged into Sale Amount — it's in Mapped
  assert.deepEqual(m.unmapped.ours, [['Tax'], [], []]);
  assert.equal(m.unmapped.marketplaces[0].length, 1);
  assert.match(m.unmapped.marketplaces[0][0], /Size$/);
});

test('one category: only its headers and its own column', () => {
  const m = mappingTableModel({ ...base, groups: [GROUPS[2]] }); // Fix
  assert.equal(m.heads.length, 1 + 1 + 1);
  assert.deepEqual(m.mapped.map((r) => r.header), ['Fee']);
  assert.deepEqual(m.unmapped.header, []);
});

test('the workbook: All Categories, All Headers, then a sheet per category', async () => {
  const wb = await buildCategoriesWorkbook({ config: { headers: HEADERS }, marketplaces: MARKETPLACES, headerGroups: HEADER_GROUPS, isHidden: (id) => id === 'hdr_tax' });
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['All Categories', 'All Headers', 'General', 'Final', 'Fix']);

  // All Headers — one documented row per header.
  const all = wb.getWorksheet('All Headers');
  assert.equal(all.getRow(1).getCell(2).value, 'Header');
  assert.equal(all.rowCount, 1 + HEADERS.length);
  const rowNamed = (name) => { let found = null; all.eachRow((r) => { if (r.getCell(2).value === name) found = r; }); return found; };
  assert.equal(rowNamed('Fee').getCell(3).value, 'Fix'); // its category
  assert.equal(rowNamed('Tax').getCell(8).value, 'Hidden');
  assert.match(String(rowNamed('Sale Amount').getCell(11).value), /Meesho › .*Final Price/);
  const ws = wb.getWorksheet('All Categories');
  const col1 = [];
  ws.eachRow((row) => col1.push(String(row.getCell(1).value ?? '')));
  assert.match(col1[0], /^Our Headers Mapped By/);
  assert.equal(col1[1], 'MAPPED · 3');
  assert.deepEqual(col1.slice(2, 5), ['Order Id', 'Sale Amount', 'Fee']);
  assert.equal(col1[5], 'UNMAPPED');
  assert.equal(col1[6], 'Tax');
  assert.equal(ws.getRow(3 + 1).getCell(3).value, 'Sale Amount\nGross'); // Final column of the Sale Amount row
});
