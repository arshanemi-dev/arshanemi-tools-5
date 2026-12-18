import test from 'node:test';
import assert from 'node:assert/strict';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';
import { readHeaderFromRow, rowValueReader } from '../lib/profitLoss/resolveTemplate.js';
import { withTxnByPaymentDate } from '../lib/profitLoss/txnByPaymentDate.js';
import { NON_ORDER_PREFIX } from '../lib/profitLoss/nonOrderRows.js';

const txn = { id: RESERVED_HEADER_IDS.transactionId, name: 'Transaction-Id', type: 'text', source: 'manual', mappedFrom: { sources: [{ src: 'pay::Order Payments', column: 'Transaction ID' }], exact: true } };
const date = { id: 'td', name: 'Transaction Date', type: 'date', source: 'manual', mappedFrom: { sources: [{ src: 'pay::Order Payments', column: 'Payment Date' }, { src: 'pay::Ads Cost', column: 'Deduction Date' }], exact: true } };
const headers = [txn, date];
const pay = (id, day, company = 'Meesho_A') => ({ rowId: id, orderId: id, company, src: 'pay::Order Payments', meta: { 'Transaction ID': `UTR-${day}`, 'Payment Date': day } });
const ad = (id, day, company = 'Meesho_A') => ({ rowId: id, orderId: `${NON_ORDER_PREFIX}${id}`, company, src: 'pay::Ads Cost', meta: { 'Deduction Date': day } });

test('an Ads line takes the Transaction-Id paid on its Deduction Date — the same account\'s', () => {
  const rows = [pay('o1', '2026-07-01'), pay('o2', '2026-07-01'), pay('o3', '2026-07-06'), ad('a1', '2026-07-01'), ad('a2', '2026-07-06'), ad('a3', '2026-07-20'), ad('a4', '2026-07-01', 'Meesho_B')];
  const out = withTxnByPaymentDate(headers, rows, rowValueReader(headers));
  const read = (r) => readHeaderFromRow(txn, r) || '';
  assert.deepEqual(out.map(read), ['UTR-2026-07-01', 'UTR-2026-07-01', 'UTR-2026-07-06', 'UTR-2026-07-01', 'UTR-2026-07-06', '', '']);
  assert.equal(rows[3].settlementId, undefined); // the rows given are left as they were
});

test('nothing to look up → the same rows back', () => {
  const rows = [pay('o1', '2026-07-01')];
  assert.equal(withTxnByPaymentDate(headers, rows, rowValueReader(headers)), rows);
});

test('no payment on the Deduction Date → the next payment within 7 days, else the one before', () => {
  const rows = [pay('o1', '2026-07-01'), pay('o2', '2026-07-05'), ad('a1', '2026-07-03'), ad('a2', '2026-07-10'), ad('a3', '2026-07-20')];
  const out = withTxnByPaymentDate(headers, rows, rowValueReader(headers));
  assert.deepEqual(out.map((r) => readHeaderFromRow(txn, r) || ''), ['UTR-2026-07-01', 'UTR-2026-07-05', 'UTR-2026-07-05', 'UTR-2026-07-05', '']);
});
