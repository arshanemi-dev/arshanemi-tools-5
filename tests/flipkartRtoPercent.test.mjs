import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFormula } from '../lib/profitLoss/formula.js';
import { FILTER_RULES } from '../lib/profitLoss/rulesInfo.js';

// Flipkart Rule 4 (flipkartRules.js): an order cancelled after dispatch is an
// RTO — with the template's own formulas (Template Settings).
test('Dispatch To RTO %: cancelled after dispatch counts, cancelled before does not', () => {
  const row = (id, status, ret) => ({ 'Order-Id': id, Flipkart_Status: status, 'Flipkart_Return Type': ret });
  const rows = [
    row('delivered', 'DELIVERED', 'NA'),
    row('customer return', 'RETURNED', 'Customer Return'),
    row('cancelled after dispatch', 'RETURNED', 'Logistics Return'),
    row('cancelled after dispatch', 'RETURNED', 'Logistics Return'), // a second payment line
    row('rto', 'RETURNED', 'Logistics Return'),
    row('cancelled before dispatch', 'CANCELLED', ''),
  ];
  const run = (f) => evaluateFormula(f, {}, Object.keys(rows[0]), rows);
  const rto = run('COUNTUNIQUE([Order-Id], [Flipkart_Return Type], "Logistics Return")');
  const dispatch = run('COUNTUNIQUE([Order-Id])') - run('COUNTUNIQUE([Order-Id], [Flipkart_Status], "Cancelled")');
  assert.equal(rto, 2);
  assert.equal(dispatch, 4);
});

test('the rule is on the Rules page, under Flipkart only', () => {
  const has = (key) => (FILTER_RULES[key].rules || []).some(([name]) => /cancelled after dispatch/i.test(name));
  assert.deepEqual(Object.keys(FILTER_RULES).filter(has), ['flipkart']);
  assert.ok(FILTER_RULES.flipkart.headers.includes('Dispatch To RTO %'));
});
