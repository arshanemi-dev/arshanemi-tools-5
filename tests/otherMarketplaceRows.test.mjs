import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEmptyGlobalConfig, makeHeader } from '../data/templateSchema.js';
import { effectiveConfig, readingConfig } from '../lib/profitLoss/effectiveConfig.js';
import { resolveTemplate, rowValueReader } from '../lib/profitLoss/resolveTemplate.js';
import { headerInfoFormulas } from '../lib/profitLoss/marketplaceHeaderLinks.js';

// Every header is common; the picked Market Place only decides what an
// upload WRITES (effectiveConfig). Rows are READ the same whichever is picked
// (readingConfig): each row by its own marketplace's mappings. Before, every
// Flipkart row showed a blank SKU ID, Transaction-Id and amount while Meesho
// was picked, Meesho's "any sheet" mappings read other marketplaces' rows,
// and the picked marketplace's rules decided how every row was read.

const MS = 'mp_ms';
const FK = 'mp_fk';
const h = (name, extra = {}) => ({ ...makeHeader({ name, type: 'text', source: 'manual' }), ...extra });
const sku = h('SKU ID');
const msSku = h('Meesho_SKU ID', { marketplaceLink: { headerId: sku.id, marketplaceId: MS } });
const fkSku = h('Flipkart_SKU ID', { marketplaceLink: { headerId: sku.id, marketplaceId: FK } });
const sale = h('Sale', { type: 'number', format: 'money' });
const msSale = h('Meesho_Sale', { type: 'number', format: 'money', marketplaceLink: { headerId: sale.id, marketplaceId: MS } });
const fkSale = h('Flipkart_Sale', { type: 'number', format: 'money', marketplaceLink: { headerId: sale.id, marketplaceId: FK } });
const msDate = h('Meesho_Order Date'); // mapped by Meesho to "any sheet"
const state = h('State'); // mapped by Flipkart to one named sheet only
const headers = [
  { ...sku, fromHeaders: [msSku.id, fkSku.id] }, msSku, fkSku,
  { ...sale, fromHeaders: [msSale.id, fkSale.id] }, msSale, fkSale,
  msDate, state,
];
const msSlot = { id: 'slot_ms', label: 'Orders', mappings: [
  { headerId: msSku.id, sheetHeader: 'SKU', sheet: 'Orders' },
  { headerId: msSale.id, sheetHeader: 'Selling Price', sheet: 'Orders' },
  { headerId: msDate.id, sheetHeader: 'Order Date' }, // any sheet
] };
const fkSlot = { id: 'slot_fk', label: 'Settled', mappings: [
  { headerId: fkSku.id, sheetHeader: 'Seller SKU', sheet: 'Orders' },
  { headerId: fkSale.id, sheetHeader: 'Sale Amount (Rs.)', sheet: 'Orders' },
  { headerId: state.id, sheetHeader: 'Buyer State', sheet: 'Orders' },
] };
const global = { ...makeEmptyGlobalConfig(), headers };
// What the dashboard passes: its `templates`.
const templates = [
  { id: MS, marketplaceName: 'Meesho', config: { fileSlots: [msSlot], marketplace: { name: 'Meesho' } } },
  { id: FK, marketplaceName: 'Flipkart', config: { fileSlots: [fkSlot], marketplace: { name: 'Flipkart' } } },
];
const writeCfg = (id) => effectiveConfig(global, templates.find((t) => t.id === id).config, null, id);
const readCfg = (id) => readingConfig(writeCfg(id), global, templates);

const fkRow = { rowId: 'f1', orderId: 'F1', sku: 'S-F', company: 'Flipkart_AN', src: 'slot_fk::Orders', meta: { 'Seller SKU': 'S-F', 'Sale Amount (Rs.)': 300, 'Order Date': '2026-07-02', State: 'guess-me-not' } };
const msRow = { rowId: 'm1', orderId: 'M1', sku: 'S-M', company: 'Meesho_AN', src: 'slot_ms::Orders', meta: { SKU: 'S-M', 'Selling Price': 200, 'Order Date': '2026-07-01', 'Seller SKU': 'not-mine', State: 'Delhi' } };
const oldFk = { rowId: 'f2', orderId: 'F2', sku: 'S-F2', company: 'Flipkart_AN', meta: { 'Seller SKU': 'S-F2', 'Sale Amount (Rs.)': 50 } }; // saved before rows kept their sheet

test('every row reads its own marketplace\'s columns, whichever marketplace is picked', () => {
  for (const id of [MS, FK]) {
    const cfg = readCfg(id);
    const read = rowValueReader(cfg.headers);
    const H = (name) => cfg.headers.find((x) => x.name === name);
    assert.equal(read(H('SKU ID'), fkRow), 'S-F', `Flipkart row, ${id} picked`);
    assert.equal(read(H('SKU ID'), msRow), 'S-M', `Meesho row, ${id} picked`);
    assert.equal(read(H('SKU ID'), oldFk), 'S-F2', `old Flipkart row, ${id} picked`);
    assert.equal(Number(read(H('Sale'), fkRow)), 300);
    assert.equal(Number(read(H('Sale'), msRow)), 200);
    // Each marketplace header stays its own.
    assert.equal(read(H('Flipkart_SKU ID'), msRow), undefined);
    assert.equal(read(H('Meesho_SKU ID'), fkRow), undefined);
  }
});

test('a marketplace\'s "any sheet" mapping reads its own rows only, and strict rules follow each row', () => {
  for (const id of [MS, FK]) {
    const cfg = readCfg(id);
    const read = rowValueReader(cfg.headers);
    const H = (name) => cfg.headers.find((x) => x.name === name);
    assert.equal(read(H('Meesho_Order Date'), msRow), '2026-07-01', `${id} picked`);
    assert.equal(read(H('Meesho_Order Date'), fkRow), undefined, `${id} picked — Meesho's mapping never reads a Flipkart row`);
    // Flipkart maps State to a named sheet only: a Flipkart row never guesses it from a same-named column…
    assert.equal(read(H('State'), fkRow), undefined, `${id} picked`);
    // …while Meesho doesn't map it, so its row is read by the column's name, as an unmapped header always was.
    assert.equal(read(H('State'), msRow), 'Delhi', `${id} picked`);
  }
});

test('the same SKU table, whichever marketplace is picked', () => {
  const tables = [MS, FK].map((id) => {
    const cfg = readCfg(id);
    const out = resolveTemplate(cfg, { canonicalRows: [fkRow, msRow, oldFk] });
    return out.tableRows.map((r) => Object.fromEntries(cfg.headers.map((x) => [x.name, r.cells[x.id]?.raw ?? ''])));
  });
  assert.deepEqual(tables[0], tables[1]);
  const total = tables[0].reduce((a, r) => a + (Number(r.Sale) || 0), 0);
  assert.equal(total, 550);
});

test('an upload still writes the picked marketplace\'s way', () => {
  const w = writeCfg(MS);
  const H = (name) => w.headers.find((x) => x.name === name);
  assert.deepEqual(H('SKU ID').fromHeaders, [msSku.id]); // its own marketplace header
  assert.equal(H('Meesho_SKU ID').mappedFrom.sources[0].src, 'slot_ms::Orders');
  assert.equal(H('Flipkart_SKU ID').mappedFrom, null); // another marketplace's file never maps an upload here
  assert.equal(w.headers.some((x) => x.marketplaceReading || x.fromHeadersByMarketplace), false);
  assert.deepEqual(w.fileSlots, [msSlot]);
  // The reading config keeps the picked marketplace's upload slots and settings.
  assert.deepEqual(readCfg(MS).fileSlots, [msSlot]);
  assert.equal(readCfg(FK).marketplace.name, 'Flipkart');
});

test('a row of no known marketplace reads any marketplace\'s columns by name', () => {
  const stray = { rowId: 'x', orderId: 'X1', sku: 'S-X', company: 'Old_AN', meta: { 'Seller SKU': 'S-X' } };
  const cfg = readCfg(MS);
  assert.equal(rowValueReader(cfg.headers)(cfg.headers.find((x) => x.name === 'Flipkart_SKU ID'), stray), 'S-X');
});

test('a formula written "=sum(…)" shows in the ⓘ without its "s" cut off', () => {
  const f = { ...makeHeader({ name: 'Total', type: 'formula', source: 'manual' }), formula: '=sum([Sale])' };
  assert.equal(headerInfoFormulas([f], null).get(f.id)?.formula, 'sum([Sale])');
});
