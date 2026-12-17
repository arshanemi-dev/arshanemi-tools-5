import test from 'node:test';
import assert from 'node:assert/strict';
import { durationStartIso, filterDateOf, rowDateReader } from '../lib/profitLoss/resolveTemplate.js';

const duration = { id: 'dur', name: 'Transaction Durations', type: 'text', source: 'manual', mappedFrom: { sources: [{ src: 'pay::Ads Cost', column: 'Deduction Duration' }], exact: true } };
const ad = { rowId: 'n1', orderId: '', settlementDate: '2026-07-01', src: 'pay::Ads Cost', meta: { 'Deduction Duration': '2026-06-29' } };
const order = { rowId: 'o1', orderId: 'A', orderDate: '2026-07-03', settlementDate: '2026-07-10', meta: {} };

test('Settlement Date Wise is as before; Order Date Wise reads a line\'s Transaction Duration', () => {
  assert.equal(rowDateReader([duration], 'settlement'), filterDateOf);
  const od = rowDateReader([duration], 'order');
  assert.equal(od(ad), '2026-06-29'); // June's ad, paid on 1 July → June
  assert.equal(od(order), '2026-07-03'); // an order: its Order Date either way
  assert.equal(od({ ...ad, meta: {} }), '2026-07-01'); // no duration → the day it was paid
  assert.equal(rowDateReader([], 'order'), filterDateOf); // no Transaction Durations header
});

test('a duration cell gives the day it starts', () => {
  assert.equal(durationStartIso('2026-06-29'), '2026-06-29');
  assert.equal(durationStartIso('29/06/2026 - 05/07/2026'), '2026-06-29');
  assert.equal(durationStartIso('2026-06-29 to 2026-07-05'), '2026-06-29');
  assert.equal(durationStartIso(''), null);
  assert.equal(durationStartIso('n/a'), null);
});
