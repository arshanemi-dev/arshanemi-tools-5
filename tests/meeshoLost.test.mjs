import test from 'node:test';
import assert from 'node:assert/strict';
import { meeshoStatusSetup, meeshoLostOrders, withMeeshoLost, MEESHO_LOST } from '../lib/profitLoss/meeshoRules.js';
import { readHeaderFromRow } from '../lib/profitLoss/resolveTemplate.js';

// Meesho Rules 2 and 3 (meeshoRules.js): LOST in the Order File is Lost;
// RTO / Cancelled in the Order File with RTO / Cancelled payments above ₹0
// is Lost too. The order's every row reads Lost.
const ORDER_SLOT = 'slot_order';
const PAY_SLOT = 'slot_pay';
const ORDER_SRC = `${ORDER_SLOT}::Sheet1`;
const status = {
  id: 'hdr_meesho_status', name: 'Meesho_Status', type: 'text',
  marketplaceLink: { headerId: 'hdr_status', marketplaceId: 'mp_me' },
  marketplaceReading: {
    routing: { slots: { [ORDER_SLOT]: 'mp_me', [PAY_SLOT]: 'mp_me' }, prefixes: [['meesho_', 'mp_me']] },
    byMarketplace: { mp_me: { exact: false, sources: [
      { src: null, column: 'Live Order Status', slot: PAY_SLOT, sheet: null },
      { src: ORDER_SRC, column: 'Reason for Credit Entry', slot: ORDER_SLOT, sheet: 'Sheet1' },
    ] } },
  },
};
const config = {
  marketplaceNames: { mp_me: 'Meesho', mp_fk: 'Flipkart' },
  headers: [{ id: 'hdr_status', name: 'Status', type: 'text', fromHeaders: ['hdr_meesho_status'] }, status],
};
const setup = meeshoStatusSetup(config, [ORDER_SLOT]);

// An Order File line, joined (or not) with a payment of the same order.
const row = (orderId, { own = '', pay = '', settlement = 0, company = 'Meesho_Freelax' } = {}) => ({
  orderId, company, settlement, src: own ? ORDER_SRC : `${PAY_SLOT}::Order Payments`,
  meta: { ...(pay ? { 'Live Order Status': pay } : {}), ...(own ? { 'Reason for Credit Entry': own } : {}) },
  ...(own ? { bySource: { [ORDER_SRC]: { 'Reason for Credit Entry': own } } } : {}),
});
const readers = { orderIdOf: (r) => r.orderId, settlementOf: (r) => r.settlement };
const lostIds = (rows) => [...meeshoLostOrders(rows, setup, readers)].map((k) => k.split('\u0000')[1]).sort();

test('the setup finds Meesho_Status and tells the Order File status from the Payment File one', () => {
  assert.equal(setup.header.id, status.id);
  assert.deepEqual(setup.order.map((s) => s.column), ['Reason for Credit Entry']);
  assert.deepEqual(setup.payment.map((s) => s.column), ['Live Order Status']);
  assert.equal(meeshoStatusSetup(config, []), null); // no Order File button known: no rule
});

test('LOST in the Order File: Lost on every row, whatever the payments say', () => {
  // 337001592883442688_1: Order File LOST, payments RTO (₹0) then Cancelled (₹268.85).
  const rows = [row('A', { own: 'LOST', pay: 'RTO', settlement: 0 }), row('A', { pay: 'Cancelled', settlement: 268.85 })];
  assert.deepEqual(lostIds(rows), ['A']);
  const out = withMeeshoLost(rows, setup, readers);
  assert.deepEqual(out.map((r) => readHeaderFromRow(status, r)), [MEESHO_LOST, MEESHO_LOST]);
  assert.equal(rows[0].fixedValues, undefined); // the uploaded rows are not changed
});

test('RTO or Cancelled in the Order File, paid above ₹0 for RTO / Cancelled: Lost', () => {
  assert.deepEqual(lostIds([row('B', { own: 'RTO_COMPLETE', pay: 'RTO', settlement: -280.18 }), row('B', { pay: 'Cancelled', settlement: 560.36 })]), ['B']);
  assert.deepEqual(lostIds([row('C', { own: 'CANCELLED', pay: 'Cancelled', settlement: 299.01 })]), ['C']);
});

test('not paid for RTO / Cancelled: it stays as it is', () => {
  assert.deepEqual(lostIds([row('D', { own: 'RTO_COMPLETE', pay: 'RTO', settlement: 0 })]), []); // ₹0
  assert.deepEqual(lostIds([row('E', { own: 'CANCELLED', pay: 'Return', settlement: -157 })]), []); // a Return payment
  assert.deepEqual(lostIds([row('F', { own: 'CANCELLED' })]), []); // no payment at all
  // A Delivered payment of another size is not an RTO / Cancelled payment.
  assert.deepEqual(lostIds([row('G', { own: 'DELIVERED', pay: 'Delivered', settlement: 254 }), row('G', { own: 'CANCELLED', pay: 'Delivered' })]), []);
});

test('only Meesho rows, and the same Order Id in two accounts is two orders', () => {
  assert.deepEqual(lostIds([row('H', { own: 'LOST', company: 'Flipkart_Freelax' })]), []);
  const rows = [row('I', { own: 'LOST' }), row('I', { own: 'DELIVERED', company: 'Meesho_Other' })];
  const out = withMeeshoLost(rows, setup, readers);
  assert.equal(readHeaderFromRow(status, out[0]), MEESHO_LOST);
  assert.equal(out[1], rows[1]);
});

test('no Lost order: the very same rows come back', () => {
  const rows = [row('J', { own: 'DELIVERED', pay: 'Delivered', settlement: 250 })];
  assert.equal(withMeeshoLost(rows, setup, readers), rows);
});
