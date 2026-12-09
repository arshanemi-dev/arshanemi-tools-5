import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { ourHeaderBases } from '@/lib/profitLoss/headerHierarchy';
import { buildHeaderHierarchyWorkbook, guideRows, headerHierarchyRows } from '@/lib/sheet/headerHierarchyWorkbook';
import { FORMULA_GUIDE, MAPPING_GUIDE } from '@/lib/profitLoss/formulaGuide';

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
    tabs: [{ id: 't', name: 'Quick P&L', headerIds: ['c', 'pl'], titleCardIds: ['tc'], totals: { c: { mode: 'sum' }, pl: { mode: 'formula', formula: '[P&L]/[Cancelled]' }, x: { mode: 'auto' } } }],
    overviewTabs: [],
    titleCards: [{ id: 'tc', name: 'Cancel card', description: 'Cancelled orders', mainValue: { type: 'formula', format: 'int', formula: '[Cancelld]' }, subValue: { type: 'formula', format: 'money', formula: '' } }],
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
  // a sub header of a marketplace not ticked isn't listed under its Our Header either
  const { mapped, columns } = headerHierarchyRows({ config: template(), marketplaces: [shown[1]] });
  assert.deepEqual(mapped.map((r) => r.sub || r.header), ['Cancelled', 'Flipkart_Cancelled', '&MS Return']);
  assert.deepEqual(columns, []);
  // none ticked → the Our Headers only
  assert.deepEqual(headerHierarchyRows({ config: template(), marketplaces: [] }).all.filter((r) => r.level === 1).map((r) => r.row), ['Not linked']);
});

test('how and why: every formula explained, the mapping, the columns, Title Cards and Total rows', () => {
  const { formulas, mapped, columns, cards, totals, counts } = headerHierarchyRows({ config: template(), marketplaces: shown });
  assert.deepEqual(formulas.map((f) => [f.ourHeader, f.market, f.name]), [['Cancelled', 'Flipkart', 'Flipkart_Cancelled'], ['P&L', 'All · common', 'P&L']]);
  assert.match(formulas[0].how, /Counts rows where Flipkart_Status is “Cancelled”/);
  assert.equal(formulas[0].description, '(uses the common one) Orders cancelled');
  assert.match(formulas[1].how, /Reads: Cancelled/);
  // the Our Header, then its sub headers in the order a row tries them, each with where its value comes from
  assert.deepEqual(mapped.map((r) => [r.level, r.order ?? '', r.sub || r.header, r.market]), [
    [0, '', 'Cancelled', 'All · common'],
    [1, 1, 'Meesho_Cancelled', 'Meesho'],
    [1, 2, 'Flipkart_Cancelled', 'Flipkart'],
    [1, 3, '&MS Return', 'Not linked'],
  ]);
  assert.match(mapped[0].shows, /Adds up|Shows exactly/);
  assert.match(mapped[1].source, /^Meesho › Orders › Sheet1 › Status/);
  assert.equal(mapped[2].source, 'Formula: COUNT([Flipkart_Status], "Cancelled")');
  assert.equal(mapped[3].source, 'Nothing mapped yet');
  // every sheet column and the header it feeds
  assert.deepEqual(columns.map((c) => [c.market, c.file, c.sheet, c.column, c.mapped, c.header, c.ourHeader]), [['Meesho', 'Orders', 'Sheet1', 'Status', 'Yes', 'Meesho_Cancelled', 'Cancelled']]);
  // a card: its main value (the sub value is empty), the tabs it's on, a misspelt name flagged
  assert.deepEqual(cards.map((r) => [r.name, r.part, r.formula, r.tabs]), [['Cancel card', 'Main', '[Cancelld]', 'Quick P&L']]);
  assert.match(cards[0].check, /\[Cancelld\] is not a header name/);
  // a tab's own Total rules — Auto isn't listed
  assert.deepEqual(totals.map((t) => [t.tab, t.name, t.mode, t.formula]), [['Quick P&L', 'Cancelled', 'Sum', ''], ['Quick P&L', 'P&L', 'Formula', '[P&L]/[Cancelled]']]);
  assert.match(totals[1].how, /\[X\] is X’s total/);
  assert.deepEqual([counts.ourHeaders, counts.formulas, counts.mapped, counts.columns, counts.columnsMapped, counts.toCheck], [2, 2, 1, 1, 1, 3]); // the card's misspelt name, [Flipkart_Status] (not a header here), and Flipkart_Cancelled before &MS Return
});

test('the guides: a bold row per part, then its rules and examples', () => {
  const { formulaGuide, mappingGuide } = guideRows();
  assert.equal(formulaGuide.filter((r) => r.part === 'Part').length, FORMULA_GUIDE.length);
  assert.equal(formulaGuide.filter((r) => r.part === 'Example').length, FORMULA_GUIDE.reduce((n, s) => n + s.examples.length, 0));
  assert.equal(mappingGuide.filter((r) => r.part === 'Part').length, MAPPING_GUIDE.length);
  assert.ok(formulaGuide.filter((r) => r.part === 'Part').every((r) => r.level === 0));
});

test('the Excel: Our Header rows bold, marketplace rows a group Excel can fold, a sheet per marketplace, then the how and why', async () => {
  const wb = await buildHeaderHierarchyWorkbook({ config: template(), marketplaces: shown });
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await wb.xlsx.writeBuffer());
  assert.deepEqual(back.worksheets.map((ws) => ws.name), [
    'Read Me', 'All Headers', 'Meesho', 'Flipkart', 'Formulas Explained', 'Our Header Mapping',
    'Column Mapping', 'Title Cards', 'Tab Total Rows', 'Formula Guide', 'Mapping Guide',
  ]);
  assert.equal(back.getWorksheet('Read Me').getCell('A1').value, 'Headers, Formulas & Mapping');
  // a "Things to check" cell with something in it is amber
  assert.equal(back.getWorksheet('Title Cards').getRow(2).getCell(8).fill?.fgColor?.argb, 'FFFEF3C7');
  assert.equal(back.getWorksheet('Our Header Mapping').getRow(3).outlineLevel, 1);
  const ws = back.getWorksheet('All Headers');
  assert.equal(ws.getCell('A1').value, 'Our Header');
  assert.deepEqual([2, 3, 4, 5, 6].map((n) => ws.getRow(n).outlineLevel || 0), [0, 1, 1, 1, 0]);
  assert.equal(ws.getRow(2).getCell(1).font?.bold, true);
  assert.equal(ws.properties.outlineProperties?.summaryBelow, false);
});
