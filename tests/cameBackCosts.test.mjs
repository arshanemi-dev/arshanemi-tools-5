import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutCameBackCosts } from '../lib/profitLoss/skuCosts.js';

// RTO, Cancelled and Customer Return orders never take a product cost —
// every marketplace (asked for on 2026-12-24).
const cost = { cogs: 158, costGst: 7.9, finalCost: 165.9, otherExpense: 10, minPayout: 200 };
const row = (orderId, status, extra = {}) => ({ orderId, company: 'Meesho_A', sku: 'S', status: 'delivered', meta: { Status: status }, skuCost: { ...cost }, ...extra });
const statusOf = (r) => r.meta.Status;
const run = (rows) => withoutCameBackCosts(rows, { statusOf });

for (const status of ['RTO', 'RTO_COMPLETE', 'CANCELLED', 'Cancelled', 'Return', 'Customer Return']) {
  test(`${status}: no product cost, Office Expense and Min Payout stay`, () => {
    const [r] = run([row('1', status)]);
    assert.equal(r.skuCost.cogs, undefined);
    assert.equal(r.skuCost.costGst, undefined);
    assert.equal(r.skuCost.finalCost, undefined);
    assert.equal(r.skuCost.otherExpense, 10);
    assert.equal(r.skuCost.minPayout, 200);
    assert.equal(r.costElsewhere, true); // the engine takes no SKU price either
  });
}

test('one row of the order saying Return takes the cost off all its rows', () => {
  const out = run([row('1', 'DELIVERED'), row('1', 'Return')]);
  assert.deepEqual(out.map((r) => r.skuCost.cogs), [undefined, undefined]);
});

test('Delivered, Exchange and DOOR_STEP_EXCHANGED keep their cost', () => {
  const rows = [row('1', 'DELIVERED'), row('2', 'Exchange'), row('3', 'DOOR_STEP_EXCHANGED')];
  assert.equal(run(rows), rows);
});

test('a Meesho Lost order keeps its cost, even with an RTO row', () => {
  const rows = [row('1', 'Lost'), row('1', 'RTO')];
  assert.equal(run(rows), rows);
});

test('another account\'s same Order Id is a different order', () => {
  const out = run([row('1', 'RTO'), { ...row('1', 'DELIVERED'), company: 'Flipkart_A' }]);
  assert.equal(out[0].skuCost.cogs, undefined);
  assert.equal(out[1].skuCost.cogs, 158);
});

test('no Status from the template: the row\'s own status is used', () => {
  const [r] = withoutCameBackCosts([{ orderId: '9', company: 'Flipkart_A', status: 'rto', skuCost: { ...cost } }]);
  assert.equal(r.skuCost.cogs, undefined);
});

test('one size Cancelled and another Delivered (a size changed) keeps its cost', () => {
  const rows = [row('1', 'CANCELLED'), row('1', 'DELIVERED')];
  assert.equal(run(rows), rows);
});

test('Delivered then Return / RTO_COMPLETE has no cost', () => {
  assert.deepEqual(run([row('1', 'DELIVERED'), row('1', 'Return')]).map((r) => r.skuCost.cogs), [undefined, undefined]);
  assert.deepEqual(run([row('2', 'DELIVERED'), row('2', 'RTO_COMPLETE')]).map((r) => r.skuCost.cogs), [undefined, undefined]);
});

test('a blank-status adjustment row does not count as Delivered', () => {
  assert.deepEqual(run([row('1', ''), row('1', 'CANCELLED')]).map((r) => r.skuCost.cogs), [undefined, undefined]);
});
