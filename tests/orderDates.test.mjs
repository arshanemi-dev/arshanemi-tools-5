import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeUploadsAcrossSlots } from '../lib/profitLoss/mergeRows.js';
import { readHeaderFromRow } from '../lib/profitLoss/resolveTemplate.js';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';

// The same sheets give the same rows, whichever is uploaded first and whether
// they come together or one by one.
const orderH = { id: RESERVED_HEADER_IDS.orderId, name: 'Order Id', type: 'text', mappedFrom: { sheetHeaders: ['Pay Id', 'Order Id'] } };
const txnH = { id: RESERVED_HEADER_IDS.transactionId, name: 'Transaction Id', type: 'text', mappedFrom: { sheetHeader: 'Txn' } };
const dateH = { id: 'date', name: 'Order Date', type: 'date', mappedFrom: { sheetHeaders: ['Order Date'] } };
const headers = [orderH, txnH, dateH];
const order = (id, size, date) => ({ orderId: id, sku: 'S', company: 'Meesho_A', settlement: 0, orderDate: date, src: 'o::S', meta: { 'Order Id': id, Size: size, 'Order Date': date } });
const pay = (id, txn, settlement, date) => ({ orderId: id, sku: 'S', company: 'Meesho_A', settlement, settlementId: txn, orderDate: date, src: 'p::S', meta: { 'Pay Id': id, Txn: txn, Amount: String(settlement), 'Order Date': date } });
const merge = (...uploads) => mergeUploadsAcrossSlots(uploads, orderH, txnH, headers);
const up = (slotId, rows, id = slotId) => ({ id, slotId, rows });
const total = (rows) => rows.reduce((s, r) => s + (Number(r.settlement) || 0), 0);
const view = (rows) => rows.map((r) => [r.meta.Txn ?? '', r.meta.Size ?? '', r.orderDate, r.settlement]).sort();
// Saved after each upload, loaded back before the next.
const oneByOne = (...uploads) => uploads.reduce((saved, u) => merge(...(saved.length ? [up('restored', saved)] : []), u), []);

test("other marketplaces: an order's date is the first one of any sheet, whichever file comes first", () => {
  // First ordered 28 Sep (its Payment file), exchanged 2 Oct (its Orders file).
  const fk = (r) => ({ ...r, company: 'Flipkart_A' });
  const o = () => up('o', [fk(order('1', 'M', '2026-10-02'))]);
  const p = () => up('p', [fk(pay('1', 'T1', 100, '2026-09-28'))]);
  for (const rows of [merge(o(), p()), merge(p(), o()), oneByOne(o(), p()), oneByOne(p(), o())]) {
    assert.deepEqual(view(rows), [['T1', 'M', '2026-09-28', 100]]);
    assert.equal(readHeaderFromRow(dateH, rows[0]), '2026-09-28'); // and so its Order Date column
  }
});

test('Meesho Rule 7: the Order File date comes first, even an exchange line, whichever file comes first', () => {
  // 336154791614003008_1: Order File 04-10, Payment File 28-09 → 04-10.
  const o = () => up('o', [order('1', 'M', '2026-10-04')]);
  const p = () => up('p', [pay('1', 'T1', 100, '2026-09-28')]);
  for (const rows of [merge(o(), p()), merge(p(), o()), oneByOne(o(), p()), oneByOne(p(), o())]) {
    assert.deepEqual(view(rows), [['T1', 'M', '2026-10-04', 100]]);
    assert.equal(readHeaderFromRow(dateH, rows[0]), '2026-10-04');
  }
});

test('Meesho Rule 7: an order not in the Order File uses its Payment File date', () => {
  const rows = merge(up('o', [order('1', 'M', '2026-10-04')]), up('p', [pay('1', 'T1', 100, '2026-09-28'), pay('2', 'T2', 50, '2026-09-20')]));
  const byId = Object.fromEntries(rows.map((r) => [r.orderId, r.orderDate]));
  assert.deepEqual(byId, { 1: '2026-10-04', 2: '2026-09-20' });
});

test('an exchange line in the same file takes the first line\'s date; another order or account keeps its own', () => {
  const rows = merge(up('o', [order('1', '36', '2026-10-16'), order('1', '34', '2026-10-02'), order('2', '34', '2026-10-20'), { ...order('1', '34', '2026-10-25'), company: 'Meesho_B' }]));
  assert.deepEqual(rows.map((r) => r.orderDate), ['2026-10-02', '2026-10-02', '2026-10-20', '2026-10-25']);
  assert.equal(readHeaderFromRow(dateH, rows[0]), '2026-10-02');
});

test('a second payment in a later file keeps its money', () => {
  const o = () => up('o', [order('1', 'M', '2026-10-02')]);
  const p1 = () => up('p', [pay('1', 'T1', 100, '2026-10-02')], 'p1');
  const p2 = () => up('p', [pay('1', 'T2', -30, '2026-10-02')], 'p2');
  for (const rows of [merge(o(), p1(), p2()), oneByOne(o(), p1(), p2()), oneByOne(p1(), p2(), o())]) {
    assert.equal(total(rows), 70);
    assert.deepEqual(rows.map((r) => r.meta.Txn).sort(), ['T1', 'T2']);
  }
});

test('an exchange (two order lines, two payments) comes out the same in every order', () => {
  const o = () => up('o', [order('1', '34', '2026-10-06'), order('1', '36', '2026-10-11')]);
  const p1 = () => up('p', [pay('1', 'T1', 100, '2026-10-06')], 'p1');
  const p2 = () => up('p', [pay('1', 'T2', -30, '2026-10-06')], 'p2');
  const want = view(merge(o(), p1(), p2()));
  assert.equal(want.reduce((s, r) => s + r[3], 0), 70);
  assert.ok(want.every((r) => r[0])); // no unpaid line left beside its payment
  for (const rows of [merge(p2(), p1(), o()), oneByOne(o(), p1(), p2()), oneByOne(p1(), p2(), o())]) assert.deepEqual(view(rows), want);
});

test('two different lines under one payout both keep their money', () => {
  const o = up('o', [order('1', '34', '2026-10-06'), order('1', '36', '2026-10-11')]);
  const p = up('p', [pay('1', 'T1', 100, '2026-10-06'), { ...pay('1', 'T1', -20, '2026-10-06'), sku: 'S2' }]);
  assert.equal(total(merge(o, p)), 80);
});
