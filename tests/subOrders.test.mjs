import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeUploadsAcrossSlots } from '../lib/profitLoss/mergeRows.js';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';

// Meesho: two items bought together are …_1 and …_2 — two orders, in the
// Orders file and in the Payment file alike.
const orderH = { id: RESERVED_HEADER_IDS.orderId, name: 'Order Id', type: 'text', mappedFrom: { sheetHeaders: ['Pay Id', 'Order Id'] } };
const txnH = { id: RESERVED_HEADER_IDS.transactionId, name: 'Transaction Id', type: 'text', mappedFrom: { sheetHeader: 'Txn' } };
const order = (id, size = 'M') => ({ orderId: id, sku: 'S', company: 'Meesho_A', settlement: 0, meta: { 'Order Id': id, Size: size } });
const pay = (id, txn, settlement) => ({ orderId: id, sku: 'S', company: 'Meesho_A', settlement, settlementId: txn, meta: { 'Pay Id': id, Txn: txn } });
const merge = (...uploads) => mergeUploadsAcrossSlots(uploads, orderH, txnH, [orderH, txnH]);
const up = (slotId, rows) => ({ id: slotId, slotId, rows });
const seen = (rows) => rows.map((r) => [r.meta['Pay Id'] || r.meta['Order Id'], r.meta.Size ?? '', r.settlement]).sort();

test('only _2 paid: _1 stays its own, unpaid order — whichever file comes first', () => {
  const files = () => [up('o', [order('9_1', 'M'), order('9_2', 'L')]), up('p', [pay('9_2', 'T1', 100)])];
  const want = [['9_1', 'M', 0], ['9_2', 'L', 100]];
  assert.deepEqual(seen(merge(...files())), want);
  assert.deepEqual(seen(merge(...files().reverse())), want);
});

test('both paid: each payment on its own order', () => {
  const out = merge(up('o', [order('9_1', 'M'), order('9_2', 'L')]), up('p', [pay('9_1', 'T1', 70), pay('9_2', 'T1', 100)]));
  assert.deepEqual(seen(out), [['9_1', 'M', 70], ['9_2', 'L', 100]]);
});

test('a file with no _1 / _2 still joins the line items of the other', () => {
  const out = merge(up('p', [pay('9_1', 'T1', 70), pay('9_2', 'T1', 100)]), up('o', [order('9', 'M')]));
  assert.equal(out.length, 2);
  assert.ok(out.every((r) => r.meta.Size === 'M'));
});

test('a row saved mixed up goes once both orders have their own — not before', () => {
  const mixed = { ...order('9_1', 'M'), settlement: 100, settlementId: 'T1', savedId: 'x', meta: { 'Order Id': '9_1', Size: 'M', 'Pay Id': '9_2', Txn: 'T1' } };
  assert.equal(merge(up('restored', [mixed])).length, 1);
  assert.equal(merge(up('restored', [mixed]), up('o', [order('9_1', 'M')])).reduce((s, r) => s + r.settlement, 0), 100); // its payment isn't lost
  const again = merge(up('restored', [mixed]), up('o', [order('9_1', 'M'), order('9_2', 'L')]), up('p', [pay('9_2', 'T1', 100)]));
  assert.deepEqual(seen(again), [['9_1', 'M', 0], ['9_2', 'L', 100]]);
  assert.deepEqual(seen(merge(up('restored', [mixed, ...again]))), [['9_1', 'M', 0], ['9_2', 'L', 100]]); // and on the next load
});

test('a payment saved before its Orders file is not counted again on the next load', () => {
  const src = (slot, r) => ({ ...r, src: `${slot}::S`, meta: { ...r.meta, 'Order Date': slot === 'p' ? '2026-10-01 22:33' : '01-10-2026' } });
  const paid = src('p', pay('9_1', 'T1', 100));
  const joined = merge(up('p', [paid]), up('o', [src('o', order('9_1', 'M'))]));
  assert.equal(joined.length, 1);
  assert.deepEqual(seen(merge(up('restored', [paid, ...joined]))), [['9_1', 'M', 100]]); // both copies are in the account
  const other = { ...paid, settlement: 50, meta: { ...paid.meta, Amount: '50' } }; // another payment line of its own
  assert.equal(merge(up('restored', [other, ...joined])).length, 2);
});

test('its payment uploaded again alone never counts twice beside a mixed row', () => {
  const mixed = { ...order('9_1', 'M'), settlement: 100, settlementId: 'T1', meta: { 'Order Id': '9_1', Size: 'M', 'Pay Id': '9_2', Txn: 'T1' } };
  const out = merge(up('restored', [mixed]), up('p', [pay('9_2', 'T1', 100)]));
  assert.equal(out.reduce((s, r) => s + r.settlement, 0), 100);
});
