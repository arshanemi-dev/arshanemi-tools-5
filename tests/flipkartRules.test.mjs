import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutCameBackCosts } from '../lib/profitLoss/skuCosts.js';
import { flipkartCostStatus, flipkartUploadRows, isFlipkartRow } from '../lib/profitLoss/flipkartRules.js';

// Flipkart Rule 1 (asked on 2026-12-25): product cost follows the Order
// Report status (order_item_status) only.
const cost = { cogs: 300, costGst: 15, finalCost: 315, otherExpense: 10 };
const row = (orderId, status, extra = {}) => ({ orderId, company: 'Flipkart_A', sku: 'S', status: 'delivered', meta: { Status: status }, skuCost: { ...cost }, ...extra });
const statusOf = (r) => r.meta.Status;
const run = (rows) => withoutCameBackCosts(rows, { statusOf });

test('flipkartCostStatus reads the Order Report statuses', () => {
  assert.equal(flipkartCostStatus('CANCELLED'), 'cancelled');
  assert.equal(flipkartCostStatus('RETURNED'), 'returned');
  assert.equal(flipkartCostStatus('RETURN_REQUESTED'), 'returned');
  assert.equal(flipkartCostStatus('DELIVERED'), 'sent');
  assert.equal(flipkartCostStatus(''), null);
});

test('isFlipkartRow: by Account Name, else platform', () => {
  assert.equal(isFlipkartRow({ company: 'Flipkart_A' }), true);
  assert.equal(isFlipkartRow({ company: 'Meesho_A' }), false);
  assert.equal(isFlipkartRow({ platform: 'flipkart' }), true);
});

for (const status of ['CANCELLED', 'RETURNED', 'RETURN_REQUESTED']) {
  test(`Flipkart ${status}: no product cost, Office Expense stays`, () => {
    const [r] = run([row('1', status)]);
    assert.equal(r.skuCost.cogs, undefined);
    assert.equal(r.skuCost.costGst, undefined);
    assert.equal(r.skuCost.finalCost, undefined);
    assert.equal(r.skuCost.otherExpense, 10);
  });
}

test('Flipkart DELIVERED keeps its cost', () => {
  const [r] = run([row('2', 'DELIVERED')]);
  assert.equal(r.skuCost.finalCost, 315);
});

test('Flipkart order with no Order Report status keeps its cost', () => {
  const [r] = run([row('1', '')]);
  assert.equal(r.skuCost.finalCost, 315);
});

test('Flipkart: one item CANCELLED, another DELIVERED in the same order keeps the cost', () => {
  const out = run([row('1', 'CANCELLED'), row('1', 'DELIVERED')]);
  assert.deepEqual(out.map((r) => r.skuCost.cogs), [300, 300]);
});

test('Meesho Return still takes the cost off (rule is Flipkart only)', () => {
  const [r] = run([row('1', 'RETURN_REQUESTED', { company: 'Meesho_A' })]);
  assert.equal(r.skuCost.cogs, undefined);
});

// Rule 2: Upload File & Cost Sheet tab and SKU Cost sheet.
const readers = { statusOf, orderIdOf: (r) => r.orderId };
test('Upload tab: Cancelled / Returned / Return Requested Flipkart orders make no line', () => {
  const rows = [
    row('1', 'CANCELLED', { sku: 'A' }),
    row('2', 'RETURNED', { sku: 'B' }),
    row('3', 'RETURN_REQUESTED', { sku: 'C' }),
    row('4', 'DELIVERED', { sku: 'A' }),
    row('5', '', { sku: 'D' }), // no Order Report line — stays
    row('6', 'CANCELLED', { sku: 'E', company: 'Meesho_A' }), // not Flipkart — stays
  ];
  assert.deepEqual(flipkartUploadRows(rows, readers).map((r) => r.orderId), ['4', '5', '6']);
});

test('Upload tab: the settled row of a returned order goes too', () => {
  const rows = [row('1', 'RETURNED'), row('1', '')];
  assert.equal(flipkartUploadRows(rows, readers).length, 0);
});

test('Upload tab: one item cancelled, another delivered in the same order stays', () => {
  const rows = [row('1', 'CANCELLED'), row('1', 'DELIVERED')];
  assert.equal(flipkartUploadRows(rows, readers).length, 2);
});

test('Upload tab: same array back when nothing is left out', () => {
  const rows = [row('1', 'DELIVERED')];
  assert.equal(flipkartUploadRows(rows, readers), rows);
});
