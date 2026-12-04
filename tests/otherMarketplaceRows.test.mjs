import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEmptyGlobalConfig, makeHeader } from '../data/templateSchema.js';
import { effectiveConfig } from '../lib/profitLoss/effectiveConfig.js';
import { resolveTemplate, rowValueReader } from '../lib/profitLoss/resolveTemplate.js';
import { headerInfoFormulas } from '../lib/profitLoss/marketplaceHeaderLinks.js';

// The dashboard shows every account's rows whichever Market Place is picked:
// a row of another marketplace is read the way ITS marketplace is mapped
// (lib/profitLoss/effectiveConfig.js otherMarketplaceReading). Before, every
// Flipkart row showed a blank SKU ID, Transaction-Id and amount while Meesho
// was picked.

const MS = 'mp_ms';
const FK = 'mp_fk';
const h = (name, extra = {}) => ({ ...makeHeader({ name, type: 'text', source: 'manual' }), ...extra });
const sku = h('SKU ID');
const msSku = h('Meesho_SKU ID', { marketplaceLink: { headerId: sku.id, marketplaceId: MS } });
const fkSku = h('Flipkart_SKU ID', { marketplaceLink: { headerId: sku.id, marketplaceId: FK } });
const sale = h('Sale', { type: 'number', format: 'money' });
const msSale = h('Meesho_Sale', { type: 'number', format: 'money', marketplaceLink: { headerId: sale.id, marketplaceId: MS } });
const fkSale = h('Flipkart_Sale', { type: 'number', format: 'money', marketplaceLink: { headerId: sale.id, marketplaceId: FK } });
const headers = [
  { ...sku, fromHeaders: [msSku.id, fkSku.id] }, msSku, fkSku,
  { ...sale, fromHeaders: [msSale.id, fkSale.id] }, msSale, fkSale,
];
const msSlot = { id: 'slot_ms', label: 'Orders', mappings: [
  { headerId: msSku.id, sheetHeader: 'SKU', sheet: 'Orders' },
  { headerId: msSale.id, sheetHeader: 'Selling Price', sheet: 'Orders' },
] };
const fkSlot = { id: 'slot_fk', label: 'Settled', mappings: [
  { headerId: fkSku.id, sheetHeader: 'Seller SKU', sheet: 'Orders' },
  { headerId: fkSale.id, sheetHeader: 'Sale Amount (Rs.)', sheet: 'Orders' },
] };
const global = {
  ...makeEmptyGlobalConfig(),
  headers,
  marketplaces: [{ id: MS, name: 'Meesho', fileSlots: [msSlot] }, { id: FK, name: 'Flipkart', fileSlots: [fkSlot] }],
};
const view = (id) => effectiveConfig(global, { fileSlots: [id === MS ? msSlot : fkSlot], marketplace: {} }, null, id);

const fkRow = { rowId: 'f1', orderId: 'F1', sku: 'S-F', company: 'Flipkart_AN', src: 'slot_fk::Orders', meta: { 'Seller SKU': 'S-F', 'Sale Amount (Rs.)': 300 } };
const msRow = { rowId: 'm1', orderId: 'M1', sku: 'S-M', company: 'Meesho_AN', src: 'slot_ms::Orders', meta: { SKU: 'S-M', 'Selling Price': 200, 'Seller SKU': 'not-mine' } };
const oldFk = { rowId: 'f2', orderId: 'F2', sku: 'S-F2', company: 'Flipkart_AN', meta: { 'Seller SKU': 'S-F2', 'Sale Amount (Rs.)': 50 } }; // saved before rows kept their sheet

test('every row reads its own marketplace\'s columns, whichever marketplace is picked', () => {
  for (const id of [MS, FK]) {
    const cfg = view(id);
    const read = rowValueReader(cfg.headers);
    const H = (name) => cfg.headers.find((x) => x.name === name);
    assert.equal(read(H('SKU ID'), fkRow), 'S-F', `Flipkart row, ${id} picked`);
    assert.equal(read(H('SKU ID'), msRow), 'S-M', `Meesho row, ${id} picked`);
    assert.equal(read(H('SKU ID'), oldFk), 'S-F2', `old Flipkart row, ${id} picked`);
    assert.equal(Number(read(H('Sale'), fkRow)), 300);
    assert.equal(Number(read(H('Sale'), msRow)), 200);
    // Each marketplace header stays its own: Flipkart's never reads a Meesho row.
    assert.equal(read(H('Flipkart_SKU ID'), msRow), undefined);
    assert.equal(read(H('Meesho_SKU ID'), fkRow), undefined);
  }
});

test('the picked marketplace\'s own rows read exactly as before', () => {
  const cfg = view(MS);
  const H = (name) => cfg.headers.find((x) => x.name === name);
  assert.deepEqual(H('SKU ID').fromHeaders, [msSku.id]); // as withMarketplaceSources always made it
  const read = rowValueReader(cfg.headers);
  const blank = { ...msRow, rowId: 'm2', meta: { 'Seller SKU': 'not-mine' } }; // a Meesho row without its SKU column
  assert.equal(read(H('SKU ID'), blank), undefined); // never Flipkart's "Seller SKU"
  // Template Settings' preview (no marketplace picked) is untouched.
  const preview = effectiveConfig(global, { fileSlots: [msSlot] }, null, null);
  assert.equal(preview.headers.some((x) => x.otherSources || x.fromHeadersFor), false);
});

test('a SKU table with both marketplaces\' rows adds up the same in either view', () => {
  for (const id of [MS, FK]) {
    const cfg = view(id);
    const out = resolveTemplate(cfg, { canonicalRows: [fkRow, msRow, oldFk] });
    const saleId = cfg.headers.find((x) => x.name === 'Sale').id;
    const total = out.tableRows.reduce((a, r) => a + (Number(r.cells[saleId]?.raw) || 0), 0);
    assert.equal(total, 550, `${id} picked`);
  }
});

test('built the dashboard\'s way — the marketplace list passed in, not in the config — it reads the same', () => {
  // useLiveTemplates takes `marketplaces` out of the global config (it is `templates` there).
  const { marketplaces: _all, ...appGlobal } = global;
  const templates = global.marketplaces.map((m) => ({ id: m.id, marketplaceName: m.name, config: { fileSlots: m.fileSlots, marketplace: {} } }));
  const blankBefore = effectiveConfig(appGlobal, { fileSlots: [msSlot] }, null, MS); // what the dashboard did
  const now = effectiveConfig(appGlobal, { fileSlots: [msSlot] }, null, MS, templates);
  const H = (cfg, name) => cfg.headers.find((x) => x.name === name);
  assert.equal(rowValueReader(blankBefore.headers)(H(blankBefore, 'SKU ID'), fkRow), undefined);
  assert.equal(rowValueReader(now.headers)(H(now, 'SKU ID'), fkRow), 'S-F');
  assert.equal(rowValueReader(now.headers)(H(now, 'SKU ID'), oldFk), 'S-F2');
  assert.equal(rowValueReader(now.headers)(H(now, 'SKU ID'), msRow), 'S-M');
});

test('a formula written "=sum(…)" shows in the ⓘ without its "s" cut off', () => {
  const f = { ...makeHeader({ name: 'Total', type: 'formula', source: 'manual' }), formula: '=sum([Sale])' };
  assert.equal(headerInfoFormulas([f], null).get(f.id)?.formula, 'sum([Sale])');
});
