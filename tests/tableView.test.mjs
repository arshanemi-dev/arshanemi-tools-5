import test from 'node:test';
import assert from 'node:assert/strict';
import { LEAD, visibleGroups } from '../lib/profitLoss/tableView.js';

// Template Settings' New tables: the column filters and sorts.

const row = (key, market, final, formula = '', extra = {}) => ({ key, texts: { market, final, formula }, ...extra });
const groups = [
  { key: 'can', leadText: 'Cancelled', rows: [row('can|c', 'All · common', 'Cancelled'), row('can|me', 'Meesho', 'Meesho_Cancelled', 'SUM([Qty])'), row('can|fl', 'Flipkart', 'Flipkart_Cancelled')] },
  { key: 'all', leadText: 'All Orders', rows: [row('all|c', 'All · common', 'All Orders'), row('all|fl', 'Flipkart', 'Flipkart_All Orders', 'COUNT([Order-Id])')] },
  { key: 'qty10', leadText: 'Qty 10', rows: [row('q10|c', 'All · common', 'Qty 10')] },
  { key: 'qty2', leadText: 'Qty 2', rows: [row('q2|c', 'All · common', 'Qty 2')] },
];
const keys = (out) => out.map((g) => `${g.key}:${g.rows.map((r) => r.key.split('|')[1]).join(',')}`);

test('a filter keeps the rows showing a ticked value; a group with none left goes', () => {
  assert.deepEqual(keys(visibleGroups(groups, { market: { values: ['Flipkart'] } })), ['can:fl', 'all:fl']);
  // blanks are a value too ('' = "(Blanks)")
  assert.deepEqual(keys(visibleGroups(groups, { market: { values: ['Flipkart'] }, formula: { values: [''] } })), ['can:fl']);
  // the merged column filters whole groups
  assert.deepEqual(keys(visibleGroups(groups, { [LEAD]: { values: ['All Orders'] } })), ['all:c,fl']);
  // null / no values = no filter
  assert.equal(visibleGroups(groups, { market: null }).length, 4);
});

test('sorting: the merged column orders the groups, another column the rows — naturally, blanks last', () => {
  assert.deepEqual(visibleGroups(groups, {}, { key: LEAD, dir: 'asc' }).map((g) => g.leadText), ['All Orders', 'Cancelled', 'Qty 2', 'Qty 10']);
  assert.deepEqual(visibleGroups(groups, {}, { key: LEAD, dir: 'desc' }).map((g) => g.leadText), ['Qty 10', 'Qty 2', 'Cancelled', 'All Orders']);
  const byFormula = visibleGroups(groups, {}, { key: 'formula', dir: 'asc' });
  assert.deepEqual(byFormula.find((g) => g.key === 'can').rows.map((r) => r.key), ['can|me', 'can|c', 'can|fl']); // blanks after
  assert.deepEqual(byFormula.slice(0, 2).map((g) => g.key), ['all', 'can']); // by their first row: COUNT… before SUM…
});

test('a row being added stays, on top, whatever the filters and sort', () => {
  const adding = [{ key: '__new__', leadText: '', rows: [row('__new__', '', '', '', { pinned: true })] }, ...groups];
  const out = visibleGroups(adding, { market: { values: ['Meesho'] } }, { key: LEAD, dir: 'desc' });
  assert.deepEqual(keys(out), ['__new__:', 'can:me']);
});
