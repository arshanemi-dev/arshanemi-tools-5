import test from 'node:test';
import assert from 'node:assert/strict';
import { meeshoStatusSetup, meeshoLostOrders, withMeeshoLost, withMeeshoRules, withMeeshoExchangeHeader, meeshoExchangeOrders, MEESHO_LOST, MEESHO_EXCHANGE_FLAG, MEESHO_EXCHANGE_FORMULA } from '../lib/profitLoss/meeshoRules.js';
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

// Rule 4: Exchange — the Meesho Exchange header only.
const exchangeIds = (rows) => [...meeshoExchangeOrders(rows, setup, readers)].map((k) => k.split('\u0000')[1]).sort();

test('Exchange: Payment File Exchange OR Order File DOOR_STEP_EXCHANGED', () => {
  assert.deepEqual(exchangeIds([row('K', { own: 'DELIVERED', pay: 'Exchange', settlement: 112 })]), ['K']); // payment says it
  // 337235806179107585_1: Payment File Return (₹-314), Order File DOOR_STEP_EXCHANGED.
  assert.deepEqual(exchangeIds([row('L', { own: 'DELIVERED', pay: 'Return', settlement: -314 }), row('L', { own: 'DOOR_STEP_EXCHANGED', pay: 'Return' })]), ['L']);
  assert.deepEqual(exchangeIds([row('M', { own: 'DELIVERED', pay: 'Return', settlement: -314 })]), []); // neither
});

test('Exchange marks every row of the order, and leaves Meesho_Status as it is', () => {
  const rows = [row('L', { own: 'DELIVERED', pay: 'Return', settlement: -314 }), row('L', { own: 'DOOR_STEP_EXCHANGED', pay: 'Return' })];
  const out = withMeeshoRules(rows, setup, readers);
  const flag = { id: MEESHO_EXCHANGE_FLAG.id, name: MEESHO_EXCHANGE_FLAG.name, type: 'text' };
  assert.deepEqual(out.map((r) => readHeaderFromRow(flag, r)), ['Yes', 'Yes']);
  assert.deepEqual(out.map((r) => readHeaderFromRow(status, r)), ['Return', 'Return']); // Customer Return still counts it
});

test('a Lost order that is also an Exchange gets both marks', () => {
  const out = withMeeshoRules([row('N', { own: 'LOST', pay: 'Exchange', settlement: 100 })], setup, readers);
  assert.equal(readHeaderFromRow(status, out[0]), MEESHO_LOST);
  assert.equal(out[0].fixedValues[MEESHO_EXCHANGE_FLAG.id], 'Yes');
});

test('Meesho’s Exchange header counts the hidden mark; other headers are not touched', () => {
  const exchangeOur = { id: 'hdr_exchange', name: 'Exchange', type: 'number' };
  const meeshoExchange = { id: 'hdr_me_ex', name: 'Meesho_Exchange', type: 'formula', formula: 'COUNTUNIQUE([Order-Id], [Meesho_Status], "*exchange*")', marketplaceLink: { headerId: 'hdr_exchange', marketplaceId: 'mp_me' } };
  const flipkartExchange = { id: 'hdr_fk_ex', name: 'Flipkart_Exchange', type: 'formula', formula: 'X', marketplaceLink: { headerId: 'hdr_exchange', marketplaceId: 'mp_fk' } };
  const cfg = { ...config, headers: [...config.headers, exchangeOur, meeshoExchange, flipkartExchange] };
  const out = withMeeshoExchangeHeader(cfg);
  assert.equal(out.headers.find((h) => h.id === 'hdr_me_ex').formula, MEESHO_EXCHANGE_FORMULA);
  assert.equal(out.headers.find((h) => h.id === 'hdr_fk_ex').formula, 'X');
  assert.equal(out.headers.find((h) => h.id === MEESHO_EXCHANGE_FLAG.id).isHidden, true);
  assert.equal(withMeeshoExchangeHeader(cfg), out); // the same config each time — caches still hit
  assert.equal(withMeeshoExchangeHeader(config), config); // no Meesho Exchange header: nothing changes
});
