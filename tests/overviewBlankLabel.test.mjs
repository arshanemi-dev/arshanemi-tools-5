import test from 'node:test';
import assert from 'node:assert/strict';
import { BLANK_VALUE, buildOverviewTree } from '../lib/profitLoss/overviewTree.js';

// An Overview level with no value says what is missing — "(No
// Transaction-Id)" for an order not paid yet — not "(Blank)". Its key and
// path keep BLANK_VALUE, and it still sorts last.

test('an Overview level with no value says what is missing', () => {
  const level = { id: 'txn', name: 'Transaction-Id' };
  const tree = buildOverviewTree({
    levels: [level],
    rows: [{ v: '' }, { v: 'N1' }],
    readValue: (h, r) => r.v,
    cellsFor: () => ({ cells: {}, company: '' }),
  });
  const blank = tree.find((n) => n.path[0] === BLANK_VALUE);
  assert.equal(blank.value, '(No Transaction-Id)');
  assert.equal(blank.cells.txn.display, '(No Transaction-Id)'); // what Excel / PDF show
  assert.equal(tree[tree.length - 1], blank); // still listed last
});
