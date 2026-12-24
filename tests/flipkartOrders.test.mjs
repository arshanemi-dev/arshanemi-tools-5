import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHeader, RESERVED_HEADER_IDS } from '../data/templateSchema.js';
import { cleanOrderId, ingestWorkbook } from '../lib/profitLoss/ingest.js';
import { costsOncePerOrder } from '../lib/profitLoss/skuCosts.js';
import { orderReaders } from '../lib/profitLoss/calculationTasks.js';

// Flipkart: its Order Report's "OI:" item ids (lib/profitLoss/ingest.js), and
// each item's cost on its sale row, not on a row that only pays an offer
// (lib/profitLoss/skuCosts.js costsOncePerOrder + calculationTasks.js orderReaders).

test('"OI:" comes off an order item id; anything else is left as it is', () => {
  assert.equal(cleanOrderId('OI:338100125779306100'), '338100125779306100');
  assert.equal(cleanOrderId(' oi: 338100125779306100 '), '338100125779306100');
  assert.equal(cleanOrderId('OD338100125779306100'), 'OD338100125779306100');
  assert.equal(cleanOrderId('OI:ABC'), 'OI:ABC'); // not an item number
  assert.equal(cleanOrderId(438123687498127100), 438123687498127100);
});

test('the Order Report\'s Order Id column loses its "OI:", so its rows meet the settlement\'s', () => {
  const orderId = { ...makeHeader({ name: 'Order-Id', type: 'text', source: 'manual' }), id: RESERVED_HEADER_IDS.orderId, mappedFrom: { sheetHeaders: ['order_item_id'] } };
  const wb = {
    fileName: 'ORDER REPORT.xlsx',
    sheetNames: ['Orders'],
    byTab: { Orders: { headerRow: ['order_item_id', 'order_id', 'sku'], rows: [{ order_item_id: 'OI:338100125779306100', order_id: 'OD338100125779306100', sku: 'S1' }] } },
  };
  const res = ingestWorkbook(wb, { config: { headers: [orderId] }, tag: { brand: 'B', company: 'Flipkart_B' } });
  const row = res.parts[0].rows[0];
  assert.equal(row.meta.order_item_id, '338100125779306100');
  assert.equal(row.meta.order_id, 'OD338100125779306100'); // another column — as it was
  assert.equal(wb.byTab.Orders.rows[0].order_item_id, 'OI:338100125779306100'); // the parsed sheet isn't changed
});

// The template: its Order Id (the item) and Dispatch Amount, each through Flipkart's own header.
const orderIdH = { ...makeHeader({ name: 'Order-Id', type: 'text', source: 'manual' }), id: RESERVED_HEADER_IDS.orderId, mappedFrom: { sheetHeaders: ['Order item ID'] } };
const fkSale = { ...makeHeader({ name: 'Flipkart_Dispatch Amount', type: 'number', source: 'manual' }), mappedFrom: { sheetHeaders: ['Sale Amount (Rs.)'] } };
const sale = { ...makeHeader({ name: 'Dispatch Amount', type: 'number', source: 'manual' }), fromHeaders: [fkSale.id] };
const config = { headers: [orderIdH, sale, fkSale] };
const COST = { cogs: 100, costGst: 5, otherExpense: 10 };
const row = (item, order, sku, saleAmount, extra = {}) => ({
  rowId: `${item}-${Math.random()}`, orderId: order, sku, company: 'Flipkart_B', status: 'delivered', qty: 1,
  skuCost: { ...COST }, meta: { 'Order item ID': item, 'Sale Amount (Rs.)': saleAmount }, ...extra,
});

test('an item\'s cost sits on its sale row, not on the row that only pays its offer', () => {
  const rows = [
    row('438124059201644100', 'OD438124059201644100', 'S1', 0, { meta: { 'Order item ID': '438124059201644100', 'Sale Amount (Rs.)': 0, 'Total Offer Amount (Rs.)': 8 } }),
    row('438124059201644100', 'OD438124059201644100', 'S1', 297),
  ];
  const out = costsOncePerOrder(rows, orderReaders(config));
  assert.equal(out[0].skuCost.cogs, undefined);
  assert.equal(out[0].costElsewhere, true);
  assert.equal(out[1].skuCost.cogs, 100);
  assert.equal(out[1].skuCost.costGst, 5);
  // Without the template's readers: the first row, as before.
  assert.equal(costsOncePerOrder(rows)[0].skuCost.cogs, 100);
});

test('two SKUs in one Flipkart order (OD…) keep a cost each — one per item', () => {
  const rows = [row('item-1', 'OD1', 'S1', 300), row('item-2', 'OD1', 'S2', 250)];
  assert.equal(costsOncePerOrder(rows, orderReaders(config)), rows); // nothing to move
  const byOrder = costsOncePerOrder(rows); // keyed on OD… alone, one of them lost its cost
  assert.equal(byOrder.filter((r) => r.skuCost.cogs === 100).length, 1);
});

test('the readers follow the template, and say when its mapping changed', () => {
  const r = orderReaders(config);
  const one = row('item-9', 'OD9', 'S1', '1,250.50');
  assert.equal(r.orderIdOf(one), 'item-9');
  assert.equal(r.saleOf(one), 1250.5);
  const remapped = { headers: [orderIdH, sale, { ...fkSale, mappedFrom: { sheetHeaders: ['Sale Amount'] } }] };
  assert.notEqual(orderReaders(remapped).sig, r.sig);
  assert.deepEqual(orderReaders({ headers: [] }), { sig: orderReaders({ headers: [] }).sig, orderIdOf: null, saleOf: null, cancelledOf: null, statusOf: null });
});
