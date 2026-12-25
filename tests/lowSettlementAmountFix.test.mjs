import test from 'node:test';
import assert from 'node:assert/strict';
import { lowSettlementAmountPlan, withLowSettlementAmountFix, lowSettlementAmountFormula } from '../lib/profitLoss/lowSettlementAmountFix.js';
import { finalCostOf } from '../lib/profitLoss/lowSettlement.js';
import { evaluateFormula } from '../lib/profitLoss/formula.js';

// Asked on 2026-12-25: Low Settlement Amount = Min Payout, else Final
// Product Cost, − Order Wise Settlement — every marketplace.
const link = (headerId, marketplaceId) => ({ marketplaceLink: { headerId, marketplaceId } });
const cfg = () => ({
  headers: [
    { id: 'ls', name: 'Low Settlement Amount', type: 'number' },
    { id: 'mls', name: 'Meesho_Low Settlement Amount', type: 'formula', formula: '[Meesho_Min Payout]-[Meesho_Order Wise Settlement]', ...link('ls', 'ms') },
    { id: 'fls', name: 'Flipkart_Low Settlement Amount', type: 'formula', formula: '[Flipkart_Min Payout]-[Flipkart_Order Wise Settlement]', ...link('ls', 'fk') },
    { id: 'mp', name: 'Min Payout', type: 'number' },
    { id: 'fc', name: 'Final Product Cost', type: 'formula', formula: '' },
    { id: 'mo', name: 'Meesho_Order Wise Settlement', type: 'number' },
    { id: 'fo', name: 'Flipkart_Order Wise Settlement', type: 'number' },
  ],
});

test('plan: every marketplace Low Settlement Amount gets the new formula', () => {
  const plan = lowSettlementAmountPlan(cfg());
  assert.equal(plan.problem, '');
  assert.deepEqual(plan.fixes.map((x) => [x.header.name, x.to]), [
    ['Meesho_Low Settlement Amount', 'IF(SUM([Min Payout]) > 0, SUM([Min Payout]), SUM([Final Product Cost])) - SUM([Meesho_Order Wise Settlement])'],
    ['Flipkart_Low Settlement Amount', 'IF(SUM([Min Payout]) > 0, SUM([Min Payout]), SUM([Final Product Cost])) - SUM([Flipkart_Order Wise Settlement])'],
  ]);
});

test('applied: nothing left to do', () => {
  const next = withLowSettlementAmountFix(cfg());
  assert.equal(lowSettlementAmountPlan(next), null);
  assert.equal(next.headers.find((h) => h.id === 'mls').formula, lowSettlementAmountFormula('Meesho'));
});

test('a missing header to read: a problem, nothing applied', () => {
  const c = cfg();
  c.headers = c.headers.filter((h) => h.name !== 'Final Product Cost');
  const plan = lowSettlementAmountPlan(c);
  assert.match(plan.problem, /Final Product Cost/);
  assert.equal(withLowSettlementAmountFix(c, plan), c);
});

test('the formula: Min Payout, else Final Product Cost', () => {
  const f = lowSettlementAmountFormula('Meesho');
  const names = ['Min Payout', 'Final Product Cost', 'Meesho_Order Wise Settlement'];
  const run = (row) => evaluateFormula(f, row, names, [row]);
  assert.equal(run({ 'Min Payout': 308, 'Final Product Cost': 186.9, 'Meesho_Order Wise Settlement': 289.05 }), 18.95);
  assert.equal(run({ 'Min Payout': '', 'Final Product Cost': 315, 'Meesho_Order Wise Settlement': 300 }), 15);
});

test('finalCostOf: own, else cost + GST In, else cost × GST %, else cost', () => {
  assert.equal(finalCostOf({ finalCost: 320, cogs: 300 }), 320);
  assert.equal(finalCostOf({ cogs: 300, costGst: 15 }), 315);
  assert.equal(finalCostOf({ cogs: 300, gstPct: 5 }), 315);
  assert.equal(finalCostOf({ cogs: 300 }), 300);
  assert.ok(Number.isNaN(finalCostOf({})));
});
