import test from 'node:test';
import assert from 'node:assert/strict';
import { meeshoStatusSetup, meeshoLostOrders, withMeeshoLost, withMeeshoRules, withMeeshoHeaders, meeshoExchangeOrders, MEESHO_LOST, MEESHO_EXCHANGE_FLAG, MEESHO_EXCHANGE_FORMULA } from '../lib/profitLoss/meeshoRules.js';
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
  const out = withMeeshoHeaders(cfg);
  assert.equal(out.headers.find((h) => h.id === 'hdr_me_ex').formula, MEESHO_EXCHANGE_FORMULA);
  assert.equal(out.headers.find((h) => h.id === 'hdr_fk_ex').formula, 'X');
  assert.equal(out.headers.find((h) => h.id === MEESHO_EXCHANGE_FLAG.id).isHidden, true);
  assert.equal(withMeeshoHeaders(cfg), out); // the same config each time — caches still hit
  assert.equal(withMeeshoHeaders(config), config); // no Meesho Exchange header: nothing changes
});

// Rule 5: Customer Return — Payment File status first, else Order File.
const { meeshoReturnRow, MEESHO_RETURN_FLAG, MEESHO_RETURN_FORMULA } = await import('../lib/profitLoss/meeshoRules.js');

test('Customer Return: the Payment File status comes first', () => {
  assert.equal(meeshoReturnRow(row('P', { own: 'DELIVERED', pay: 'Return', settlement: -314 }), setup), true);
  assert.equal(meeshoReturnRow(row('Q', { own: 'Return', pay: 'Delivered', settlement: 250 }), setup), false); // payment wins
  assert.equal(meeshoReturnRow(row('R', { own: 'Return' }), setup), true); // no payment: the Order File status
  assert.equal(meeshoReturnRow(row('S', { own: 'DELIVERED' }), setup), false);
});

test('Customer Return is marked even on a Lost or Exchange order, and Status is not changed', () => {
  const out = withMeeshoRules([row('T', { own: 'LOST', pay: 'Return', settlement: 100 })], setup, readers);
  assert.equal(out[0].fixedValues[MEESHO_RETURN_FLAG.id], 'Yes');
  assert.equal(readHeaderFromRow(status, out[0]), MEESHO_LOST);
  const ex = withMeeshoRules([row('U', { own: 'DOOR_STEP_EXCHANGED', pay: 'Return', settlement: -314 })], setup, readers);
  assert.deepEqual(ex[0].fixedValues, { [MEESHO_EXCHANGE_FLAG.id]: 'Yes', [MEESHO_RETURN_FLAG.id]: 'Yes' });
});

test('only Meesho_Customer Return takes the new formula', () => {
  const ret = { id: 'hdr_ret', name: 'Customer Return', type: 'number' };
  const meeshoRet = { id: 'hdr_me_ret', name: 'Meesho_Customer Return', type: 'formula', formula: 'OLD', marketplaceLink: { headerId: 'hdr_ret', marketplaceId: 'mp_me' } };
  const fkRet = { id: 'hdr_fk_ret', name: 'Flipkart_Customer Return', type: 'formula', formula: 'FK', marketplaceLink: { headerId: 'hdr_ret', marketplaceId: 'mp_fk' } };
  const out = withMeeshoHeaders({ ...config, headers: [...config.headers, ret, meeshoRet, fkRet] });
  assert.equal(out.headers.find((h) => h.id === 'hdr_me_ret').formula, MEESHO_RETURN_FORMULA);
  assert.equal(out.headers.find((h) => h.id === 'hdr_fk_ret').formula, 'FK');
  assert.equal(out.headers.find((h) => h.id === MEESHO_RETURN_FLAG.id).isHidden, true);
});

// Rule 6: Unsettled — not paid, and not Cancelled, RTO or Return.
const { MEESHO_UNSETTLED_AMOUNT_FORMULA, MEESHO_UNSETTLED_ORDER_FORMULA } = await import('../lib/profitLoss/meeshoRules.js');
const { evaluateFormula } = await import('../lib/profitLoss/formula.js');

test('Unsettled leaves out Cancelled, RTO, RTO_COMPLETE and Return lines, and paid lines', () => {
  const lines = [
    ['A1', '', 'DELIVERED', 300], // not paid: counted
    ['A2', '', 'DOOR_STEP_EXCHANGED', 200], // not paid: counted
    ['A3', '', 'CANCELLED', 999],
    ['A4', '', 'RTO_COMPLETE', 999],
    ['A5', '', 'RTO', 999],
    ['A7', '', 'Return', 999],
    ['A6', 'AXIS1', 'Delivered', 999], // paid
  ].map(([id, txn, st, price]) => ({ 'Account Name': 'Meesho_Freelax', 'Order-Id': id, 'Transaction-Id': txn, Meesho_Status: st, 'Meesho_Listing Price': price }));
  const refs = ['Account Name', 'Order-Id', 'Transaction-Id', 'Meesho_Status', 'Meesho_Listing Price'];
  assert.equal(evaluateFormula(MEESHO_UNSETTLED_AMOUNT_FORMULA, {}, refs, lines), 500);
  assert.equal(evaluateFormula(MEESHO_UNSETTLED_ORDER_FORMULA, {}, refs, lines), 2);
});

test('only Meesho’s Unsettled headers take the new formulas', () => {
  const our = (id, name) => ({ id, name, type: 'number' });
  const sub = (id, name, base, mp) => ({ id, name, type: 'formula', formula: 'OLD', marketplaceLink: { headerId: base, marketplaceId: mp } });
  const out = withMeeshoHeaders({ ...config, headers: [...config.headers,
    our('hdr_ua', 'Unsettled Amount'), our('hdr_uo', 'Unsettled Order'),
    sub('me_ua', 'Meesho_Unsettled Amount', 'hdr_ua', 'mp_me'), sub('me_uo', 'Meesho_Unsettled Order', 'hdr_uo', 'mp_me'),
    sub('fk_ua', 'Flipkart_Unsettled Amount', 'hdr_ua', 'mp_fk')] });
  const f = (id) => out.headers.find((h) => h.id === id).formula;
  assert.equal(f('me_ua'), MEESHO_UNSETTLED_AMOUNT_FORMULA);
  assert.equal(f('me_uo'), MEESHO_UNSETTLED_ORDER_FORMULA);
  assert.equal(f('fk_ua'), 'OLD');
});

// Rule 6, by the whole order: a payment on any row settles every row.
const { meeshoPaidOrders, MEESHO_PAID_FLAG } = await import('../lib/profitLoss/meeshoRules.js');

test('an order paid on any row: every row of it is marked paid', () => {
  // 336762649296713220_1: its Order File line saved apart from its payment.
  const line = { ...row('V', { own: 'DOOR_STEP_EXCHANGED' }), txn: '' };
  const payment = { ...row('V', { pay: 'Exchange', settlement: 121.43 }), txn: 'AXISCN1505868087' };
  const unpaid = { ...row('W', { own: 'DELIVERED' }), txn: '' };
  const rs = { ...readers, txnOf: (r) => r.txn };
  assert.deepEqual([...meeshoPaidOrders([line, payment, unpaid], rs)].map((k) => k.split('\u0000')[1]), ['V']);
  const out = withMeeshoRules([line, payment, unpaid], setup, rs);
  assert.deepEqual(out.map((r) => r.fixedValues?.[MEESHO_PAID_FLAG.id] ?? ''), ['Yes', 'Yes', '']);
});

test('Unsettled leaves out a line whose order is paid on another row', () => {
  const refs = ['Account Name', 'Order-Id', 'Transaction-Id', MEESHO_PAID_FLAG.name, 'Meesho_Status', 'Meesho_Listing Price'];
  const line = (id, txn, paidFlag, st, price) => ({ 'Account Name': 'Meesho_Freelax', 'Order-Id': id, 'Transaction-Id': txn, [MEESHO_PAID_FLAG.name]: paidFlag, Meesho_Status: st, 'Meesho_Listing Price': price });
  const lines = [
    line('V', '', 'Yes', 'DOOR_STEP_EXCHANGED', 289), // paid on its payment row: settled
    line('V', 'AXISCN1505868087', 'Yes', 'Exchange', 0),
    line('W', '', '', 'DELIVERED', 300), // nothing paid: unsettled
  ];
  assert.equal(evaluateFormula(MEESHO_UNSETTLED_AMOUNT_FORMULA, {}, refs, lines), 300);
  assert.equal(evaluateFormula(MEESHO_UNSETTLED_ORDER_FORMULA, {}, refs, lines), 1);
});

test('Unsettled Amount and Order both take the new formula; the hidden value is added once', () => {
  const our = (id, name) => ({ id, name, type: 'number' });
  const sub = (id, name, base) => ({ id, name, type: 'formula', formula: 'OLD', marketplaceLink: { headerId: base, marketplaceId: 'mp_me' } });
  const out = withMeeshoHeaders({ ...config, headers: [...config.headers, our('hdr_ua2', 'Unsettled Amount'), our('hdr_uo2', 'Unsettled Order'), sub('me_ua2', 'Meesho_Unsettled Amount', 'hdr_ua2'), sub('me_uo2', 'Meesho_Unsettled Order', 'hdr_uo2')] });
  assert.equal(out.headers.find((h) => h.id === 'me_ua2').formula, MEESHO_UNSETTLED_AMOUNT_FORMULA);
  assert.equal(out.headers.find((h) => h.id === 'me_uo2').formula, MEESHO_UNSETTLED_ORDER_FORMULA);
  assert.equal(out.headers.filter((h) => h.id === MEESHO_PAID_FLAG.id).length, 1);
});
