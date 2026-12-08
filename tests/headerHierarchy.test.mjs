import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { ourHeaderBases } from '@/lib/profitLoss/headerHierarchy';
import { buildHeaderHierarchyWorkbook, headerHierarchyRows } from '@/lib/sheet/headerHierarchyWorkbook';

const link = (headerId, marketplaceId) => ({ marketplaceLink: { headerId, marketplaceId } });
const h = (id, name, extra = {}) => ({ id, name, type: 'number', format: 'int', formula: '', ...extra });

// "Cancelled" with a Meesho and a Flipkart header (Meesho's reads a sheet
// column), "P&L" a formula Our Header, and an old "&MS Return" mapped into
// "Cancelled" but not linked to a marketplace.
function template() {
  return {
    headers: [
      h('c', 'Cancelled', { description: 'Orders cancelled', fromHeaders: ['c_ms', 'c_fk', 'old'] }),
      h('c_ms', 'Meesho_Cancelled', { description: 'Meesho’s own words', ...link('c', 'ms') }),
      h('c_fk', 'Flipkart_Cancelled', { type: 'formula', formula: 'COUNT([Flipkart_Status], "Cancelled")', formulaNote: 'by status', ...link('c', 'fk') }),
      h('old', '&MS Return'),
      h('pl', 'P&L', { type: 'formula', format: 'money', formula: '[Cancelled]*2' }),
    ],
    marketplaces: [
      { id: 'ms', name: 'Meesho', fileSlots: [{ id: 's1', label: 'Orders', sheets: [{ name: 'Sheet1', headers: ['Status'], include: true }], mappings: [{ headerId: 'c_ms', sheetHeader: 'Status', sheet: 'Sheet1' }] }] },
      { id: 'fk', name: 'Flipkart', fileSlots: [] },
    ],
    tabs: [{ id: 't', name: 'Quick P&L', headerIds: ['c'] }],
    overviewTabs: [],
  };
}
const shown = [{ id: 'ms', marketplaceName: 'Meesho', createdAt: '1' }, { id: 'fk', marketplaceName: 'Flipkart', createdAt: '2' }];

test('each Our Header, then its marketplace headers under it — like the New table', () => {
  const cfg = template();
  assert.deepEqual(ourHeaderBases(cfg.headers, cfg.marketplaces).map((x) => x.name), ['Cancelled', 'P&L']);
  const { all, marketplaces } = headerHierarchyRows({ config: cfg, marketplaces: shown, isHidden: (id) => id === 'c_ms' });
  assert.deepEqual(all.map((r) => [r.level, r.row, r.market, r.name]), [
    [0, 'Our Header', 'All · common', 'Cancelled'],
    [1, 'Marketplace header', 'Meesho', 'Meesho_Cancelled'],
    [1, 'Marketplace header', 'Flipkart', 'Flipkart_Cancelled'],
    [1, 'Not linked', 'Not linked', '&MS Return'],
    [0, 'Our Header', 'All · common', 'P&L'],
  ]);
  const [base, ms, fk] = all;
  assert.equal(base.readsFrom, 'Takes the value of its marketplace headers (rows below)');
  assert.equal(base.combine, 'Sum');
  assert.match(base.usedIn, /Quick P&L/);
  assert.match(ms.readsFrom, /^Meesho › Orders › Sheet1 › Status/);
  assert.equal(ms.description, 'Meesho’s own words');
  assert.equal(ms.dashboard, 'Hidden');
  assert.equal(fk.formula, 'COUNT([Flipkart_Status], "Cancelled")');
  assert.equal(fk.note, 'by status');
  assert.equal(fk.description, '(uses the common one) Orders cancelled');
  assert.equal(all[4].formula, '[Cancelled]*2');
  // a sheet per marketplace — only its own headers; its columns without the marketplace's name
  assert.deepEqual(marketplaces.map((m) => [m.name, m.rows.map((r) => r.name)]), [['Meesho', ['Meesho_Cancelled']], ['Flipkart', ['Flipkart_Cancelled']]]);
  assert.match(marketplaces[0].rows[0].readsFrom, /^Orders › Sheet1 › Status/);
});

test('only the marketplaces ticked in the Market Places row', () => {
  const { all, marketplaces } = headerHierarchyRows({ config: template(), marketplaces: [shown[1]] });
  assert.deepEqual(all.filter((r) => r.row === 'Marketplace header').map((r) => r.name), ['Flipkart_Cancelled']);
  assert.deepEqual(marketplaces.map((m) => m.name), ['Flipkart']);
  // none ticked → the Our Headers only
  assert.deepEqual(headerHierarchyRows({ config: template(), marketplaces: [] }).all.filter((r) => r.level === 1).map((r) => r.row), ['Not linked']);
});

test('the Excel: Our Header rows bold, marketplace rows a group Excel can fold, then a sheet per marketplace', async () => {
  const wb = await buildHeaderHierarchyWorkbook({ config: template(), marketplaces: shown });
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await wb.xlsx.writeBuffer());
  assert.deepEqual(back.worksheets.map((ws) => ws.name), ['All Headers', 'Meesho', 'Flipkart']);
  const ws = back.getWorksheet('All Headers');
  assert.equal(ws.getCell('A1').value, 'Our Header');
  assert.deepEqual([2, 3, 4, 5, 6].map((n) => ws.getRow(n).outlineLevel || 0), [0, 1, 1, 1, 0]);
  assert.equal(ws.getRow(2).getCell(1).font?.bold, true);
  assert.equal(ws.properties.outlineProperties?.summaryBelow, false);
});
