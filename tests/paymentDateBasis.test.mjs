import test from 'node:test';
import assert from 'node:assert/strict';
import { DATE_BASIS, rowDateReader } from '../lib/profitLoss/resolveTemplate.js';

// The Banking tab filters by the day the money was paid (asked for on 2026-12-24).
const paidH = { id: 'td', name: 'Transaction Date', type: 'date', mappedFrom: { sheetHeaders: ['Payment Date', 'Deduction Date'] } };
const durH = { id: 'dur', name: 'Transaction Durations', type: 'text', mappedFrom: { sheetHeaders: ['Deduction Duration'] } };
const headers = [paidH, durH];
const dateOf = rowDateReader(headers, DATE_BASIS.payment);

test('Payment Date Wise: a paid order goes by its Payment Date, not its Order Date', () => {
  // 336210777323873600_1: ordered 28-09, paid 19-10 → October.
  assert.equal(dateOf({ orderDate: '2026-09-28', meta: { 'Payment Date': '2026-10-19' } }), '2026-10-19');
});

test('Payment Date Wise: the settlement date comes first, then Transaction Date, then the duration', () => {
  assert.equal(dateOf({ orderDate: '2026-09-28', settlementDate: '2026-10-20', meta: { 'Payment Date': '2026-10-19' } }), '2026-10-20');
  assert.equal(dateOf({ meta: { 'Deduction Date': '2026-10-05' } }), '2026-10-05'); // an Ads line
  assert.equal(dateOf({ meta: { 'Deduction Duration': '2026-09-29 to 2026-10-05' } }), '2026-09-29');
});

test('Payment Date Wise: an order not paid yet goes by its Order Date', () => {
  assert.equal(dateOf({ orderDate: '2026-10-04', meta: {} }), '2026-10-04');
});

test('Settlement Date Wise is unchanged: the Order Date first', () => {
  assert.equal(rowDateReader(headers, DATE_BASIS.settlement)({ orderDate: '2026-09-28', settlementDate: '2026-10-19' }), '2026-09-28');
});
