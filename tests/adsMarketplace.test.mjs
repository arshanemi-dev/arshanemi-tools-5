import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEmptyGlobalConfig, makeHeader } from '../data/templateSchema.js';
import { readHeaderFromRow, resolveTemplate } from '../lib/profitLoss/resolveTemplate.js';
import { canTakeMarketplaceHeaders, withMarketplaceHeaderAdded } from '../lib/profitLoss/marketplaceHeaderLinks.js';

// Ads Cost, marketplace by marketplace: Meesho_Ads Cost reads the Payment
// file's Ads Cost tab › Total Ads Cost (each order's share of it); Ads Cost
// shows a marketplace's own header, else the engine's value.

const totalAdsCost = { sources: [{ src: 'pay::Ads Cost', column: 'Total Ads Cost', slot: 'pay', sheet: 'Ads Cost' }], exact: true, slot: 'pay', sheetHeader: 'Total Ads Cost', sheetHeaders: ['Total Ads Cost'] };

test('a header mapped to the Ads Cost tab’s Total Ads Cost reads each order’s share — 0 on an order of that file with none, blank on another file’s', () => {
  const h = { id: 'msads', name: 'Meesho_Ads Cost', type: 'number', mappedFrom: totalAdsCost };
  const charged = { orderId: 'a', src: 'pay::Order Payments', adsAlloc: { cost: 12.5, campaignIds: 'C1' }, meta: {} };
  const notCharged = { orderId: 'b', src: 'pay::Order Payments', meta: {} };
  const otherFile = { orderId: 'c', src: 'orders::Sheet1', meta: {} };
  assert.equal(readHeaderFromRow(h, charged), 12.5);
  assert.equal(readHeaderFromRow(h, notCharged), 0);
  assert.equal(readHeaderFromRow(h, otherFile), undefined);
  const campaign = { id: 'camp', name: 'Ad Campaign', type: 'text', mappedFrom: { ...totalAdsCost, sources: [{ ...totalAdsCost.sources[0], column: 'Campaign ID' }] } };
  assert.equal(readHeaderFromRow(campaign, charged), 'C1');
  // a column of another tab with the same name is read as before
  const other = { id: 'x', name: 'X', type: 'number', mappedFrom: { sources: [{ src: 'pay::Order Payments', column: 'Total Ads Cost', slot: 'pay', sheet: 'Order Payments' }], exact: true } };
  assert.equal(readHeaderFromRow(other, { ...charged, meta: { 'Total Ads Cost': 99 } }), 99);
});

test('Ads Cost shows a marketplace’s own Ads Cost header, and the engine’s value where that header has none', () => {
  const ads = { ...makeHeader({ name: 'Ads Cost', type: 'number', source: 'manual' }), primitive: 'adsCost', format: 'money', combine: 'sum' };
  const ms = { ...makeHeader({ name: 'Meesho_Ads Cost', type: 'number', source: 'manual' }), format: 'money', mappedFrom: totalAdsCost, marketplaceLink: { headerId: ads.id, marketplaceId: 'mp_ms' } };
  const fk = { ...makeHeader({ name: 'Flipkart_Ads Cost', type: 'number', source: 'manual' }), format: 'money', marketplaceLink: { headerId: ads.id, marketplaceId: 'mp_fk' } };
  const config = { ...makeEmptyGlobalConfig(), headers: [{ ...ads, fromHeaders: [ms.id, fk.id] }, ms, fk], marketplaces: [{ id: 'mp_ms', name: 'Meesho' }, { id: 'mp_fk', name: 'Flipkart' }] };
  const row = (id, sku, company, extra = {}) => ({ rowId: id, orderId: id, sku, company, qty: 1, status: 'delivered', settlement: 100, meta: {}, ...extra });
  const rows = [
    row('m1', 'S1', 'Meesho_A', { src: 'pay::Order Payments', adsAlloc: { cost: 20 } }),
    row('m2', 'S1', 'Meesho_A', { src: 'pay::Order Payments' }), // no ads that day
    row('f1', 'S2', 'Flipkart_A', { src: 'fk::Orders' }),
  ];
  const out = resolveTemplate(config, { canonicalRows: rows, ads: { mode: 'percent', value: 10 } });
  const cell = (sku, h) => out.tableRows.find((r) => r.key === sku).cells[h.id].raw;
  assert.equal(cell('S1', ms), 20); // the Total Ads Cost share
  assert.equal(cell('S1', ads), 20); // Meesho: its own header
  assert.equal(cell('S2', ads), 10); // Flipkart has no ads column: the engine's — the dashboard's 10%
  assert.equal(out.aggregate['Ads Cost'], 30);
});

test('Ads Cost can take marketplace headers; a new Meesho one reads Total Ads Cost by itself', () => {
  const ads = { ...makeHeader({ name: 'Ads Cost', type: 'number', source: 'manual' }), primitive: 'adsCost' };
  assert.ok(canTakeMarketplaceHeaders(ads));
  assert.ok(!canTakeMarketplaceHeaders({ ...ads, primitive: 'profitLoss' })); // other engine values don't
  const slot = { id: 'pay', label: 'Payment File', mappings: [], sheets: [
    { name: 'Order Payments', include: true, headers: ['Sub Order No', 'Final Settlement Amount'] },
    { name: 'Ads Cost', include: true, headers: ['Deduction Date', 'Campaign ID', 'Total Ads Cost'] },
  ] };
  const config = { ...makeEmptyGlobalConfig(), headers: [ads], marketplaces: [
    { id: 'mp_ms', name: 'Meesho', marketplace: { name: 'Meesho' }, fileSlots: [slot] },
    { id: 'mp_fk', name: 'Flipkart', marketplace: { name: 'Flipkart' }, fileSlots: [{ id: 'fk', label: 'Orders', mappings: [], sheets: [{ name: 'Orders', include: true, headers: ['Sale Amount'] }] }] },
  ] };
  const ms = withMarketplaceHeaderAdded(config, ads.id, 'mp_ms');
  assert.equal(ms.header.name, 'Meesho_Ads Cost');
  assert.ok(!ms.header.primitive); // a plain header — it reads its column
  const maps = ms.config.marketplaces.find((m) => m.id === 'mp_ms').fileSlots[0].mappings;
  assert.deepEqual(maps, [{ sheetHeader: 'Total Ads Cost', headerId: ms.header.id, sheet: 'Ads Cost' }]);
  const fk = withMarketplaceHeaderAdded(ms.config, ads.id, 'mp_fk');
  assert.equal(fk.header.name, 'Flipkart_Ads Cost');
  assert.deepEqual(fk.config.marketplaces.find((m) => m.id === 'mp_fk').fileSlots[0].mappings, []); // no ads tab: left for you
});

test('a day’s Total Ads Cost goes equally to the unique orders of that Order Date — an exchanged order only on its first date', async () => {
  const { allocateAds } = await import('../lib/profitLoss/adsLedger.js');
  const row = (orderId, orderDate, extra = {}) => ({ rowId: `${orderId}-${orderDate}-${Math.random()}`, orderId, orderDate, company: 'Meesho_A', platform: 'meesho', meta: {}, ...extra });
  const rows = [
    row('o1', '2026-07-05'),
    row('o1', '2026-07-05', { status: 'exchange' }), // the same order on a second row: one share
    row('o2', '2026-07-05'),
    row('o3', '2026-07-05'),
    row('o3', '2026-07-13'), // o3 exchanged — its replacement line, dated later
    row('o4', '2026-07-13'),
  ];
  const ledger = [
    { key: 'a', company: 'Meesho_A', spendDate: '2026-07-05', total: 30 },
    { key: 'b', company: 'Meesho_A', spendDate: '2026-07-13', total: 10 },
  ];
  const { rows: out, days } = allocateAds(rows, ledger);
  const share = (id) => out.filter((r) => r.orderId === id).reduce((n, r) => n + (r.adsAlloc?.cost || 0), 0);
  assert.deepEqual(days.map((d) => [d.spendDate, d.orders]), [['2026-07-05', 3], ['2026-07-13', 1]]);
  assert.equal(share('o1'), 10); // 30 over o1, o2, o3
  assert.equal(share('o2'), 10);
  assert.equal(share('o3'), 10); // not also part of the 13th
  assert.equal(share('o4'), 10); // the 13th's 10, all to o4
  assert.equal(out.filter((r) => r.adsAlloc).length, 4); // one row per order
});
