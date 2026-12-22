import test from 'node:test';
import assert from 'node:assert/strict';
import { rowsFromDate } from '../lib/profitLoss/uploadFromDate.js';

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
