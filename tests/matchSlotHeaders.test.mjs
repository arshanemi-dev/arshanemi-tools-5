import test from 'node:test';
import assert from 'node:assert/strict';
import { matchSlotHeaders } from '../lib/sheet/matchSlotHeaders.js';

const COMMON = ['NEFT_Ref', 'seller_order_id', 'Settled_Amount'];
const slot = (mapped, headers = [...COMMON, 'Shipping_Fee']) => ({ id: 's', sheets: [{ name: 'Sheet1', headers }], mappings: mapped.map((sheetHeader, i) => ({ sheet: 'Sheet1', headerId: `h${i}`, sheetHeader })) });
const wb = (headerRow) => ({ wb: { sheetNames: ['Sheet1'], byTab: { Sheet1: { headerRow } } } });
const check = (s, row) => matchSlotHeaders(s, row, wb(row));

test('a column nothing is mapped to may be missing', () => {
  assert.deepEqual(check(slot(COMMON), [...COMMON, 'delivery_charges']), { ok: true, missing: [] });
});

test('a mapped column missing: refused, and only that one named', () => {
  assert.deepEqual(check(slot(COMMON), ['NEFT_Ref', 'seller_order_id']), { ok: false, missing: ['Settled_Amount'] });
  assert.deepEqual(check(slot([...COMMON, 'Shipping_Fee']), COMMON).missing, ['Shipping_Fee']);
});

test('another file is still refused; column names compare as before', () => {
  assert.equal(check(slot(COMMON), ['order release id', 'size', 'order status']).ok, false);
  assert.equal(check(slot(COMMON), ['neft ref', 'Seller Order Id', 'settled amount']).ok, true);
});

test('nothing mapped yet: every saved column is needed, as before; nothing saved: always fine', () => {
  assert.deepEqual(check(slot([]), COMMON).missing, ['Shipping_Fee']);
  assert.deepEqual(check(slot(['An old column']), COMMON).missing, ['Shipping_Fee']);
  assert.equal(matchSlotHeaders({ id: 's' }, ['x']).ok, true);
});
