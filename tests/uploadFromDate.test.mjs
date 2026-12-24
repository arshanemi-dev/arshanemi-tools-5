import test from 'node:test';
import assert from 'node:assert/strict';
import { ordersFromDate, rowsFromDate } from '../lib/profitLoss/uploadFromDate.js';

// The toolbar's From Date — an upload's rows dated before it aren't added.

const rows = [
  { id: 1, orderDate: '2026-11-30' },
  { id: 2, orderDate: '2026-12-01' },
  { id: 3, orderDate: '05-12-2026' }, // as a sheet may write it
  { id: 4, orderDate: null, settlementDate: '2026-11-15' }, // no order date: its settlement date
  { id: 5 }, // no date at all: added
];

test('rows dated before the From Date are left out', () => {
  const { rows: kept, skipped } = rowsFromDate(rows, '2026-12-01');
  assert.deepEqual(kept.map((r) => r.id), [2, 3, 5]);
  assert.equal(skipped, 2);
});

test('an empty From Date adds every row', () => {
  const out = rowsFromDate(rows, '');
  assert.equal(out.rows, rows);
  assert.equal(out.skipped, 0);
});

test('an order already saved after the From Date keeps its earlier-dated payment rows', () => {
  const saved = [{ company: 'Meesho_Freelax c', orderId: '336154791614003008_1', orderDate: '04-10-2026' }];
  const payment = [
    { id: 'p1', company: 'Meesho_Freelax c', orderId: '336154791614003008_1', orderDate: '2026-09-28' },
    { id: 'p2', company: 'Meesho_Freelax c', orderId: '336154791614003008_1', orderDate: '2026-09-28' },
    { id: 'p3', company: 'Meesho_Freelax c', orderId: '999_1', orderDate: '2026-09-28' }, // not saved: skipped
    { id: 'p4', company: 'Meesho_Other', orderId: '336154791614003008_1', orderDate: '2026-09-28' }, // other account: skipped
  ];
  const keep = ordersFromDate('2026-10-01', saved, payment);
  const { rows: kept, skipped } = rowsFromDate(payment, '2026-10-01', keep);
  assert.deepEqual(kept.map((r) => r.id), ['p1', 'p2']);
  assert.equal(skipped, 2);
});

test('an order with a later row in the same upload keeps its earlier rows', () => {
  const upload = [
    { id: 'a', company: 'X', orderId: 'O1', orderDate: '2026-09-30' },
    { id: 'b', company: 'X', orderId: 'O1', orderDate: '2026-10-02' },
  ];
  const keep = ordersFromDate('2026-10-01', upload);
  assert.deepEqual(rowsFromDate(upload, '2026-10-01', keep).rows.map((r) => r.id), ['a', 'b']);
});
