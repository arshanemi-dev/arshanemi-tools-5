import test from 'node:test';
import assert from 'node:assert/strict';
import { roundCalc, roundShow } from '../lib/profitLoss/precision.js';
import { fmtInt, fmtMoney, fmtPct } from '../lib/profitLoss/fmt.js';
import { evaluateFormulaTyped } from '../lib/profitLoss/formula.js';

test('numbers show up to 3 digits after the point, no zeros added at the end', () => {
  assert.equal(fmtPct(7 * 100 / 48), '14.583%');
  assert.equal(fmtPct(12.5), '12.5%');
  assert.equal(fmtPct(25), '25%');
  assert.equal(fmtPct(0), '0%');
  assert.equal(fmtMoney(1234.5678), '1234.568'); // above 1,000 too — it used to show 1235
  assert.equal(fmtMoney(45.6), '45.6');
  assert.equal(fmtMoney(-0.0001), '0');
  assert.equal(fmtMoney(1234.5678, { symbol: true }), '₹1234.568');
  assert.equal(fmtInt(48), '48');
  assert.equal(fmtInt(2.3456), '2.346');
});

test('calculations keep 6 digits — nothing is cut to 2 on the way', () => {
  assert.equal(roundCalc(0.1 + 0.2), 0.3); // only floating-point noise goes
  assert.equal(roundCalc(7 * 100 / 48), 14.583333);
  assert.equal(roundShow(14.583333), 14.583);
  const scope = { Return: 7, Dispatch: 48 };
  const { value } = evaluateFormulaTyped('([Return]*100)/[Dispatch]', scope, ['Return', 'Dispatch']);
  assert.equal(value, 14.583333); // was 14.58
});
