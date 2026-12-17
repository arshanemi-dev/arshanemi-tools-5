import test from 'node:test';
import assert from 'node:assert/strict';
import { neftLinesPlan, withNeftLinesFixed } from '../lib/profitLoss/neftLinesFix.js';

test('a card that took NEFT Wise Deductions off adds them; the Apply then has nothing left', () => {
  const config = {
    headers: [{ id: 'pl', name: 'P&L' }, { id: 'n', name: 'NEFT Wise Deductions' }],
    marketplaces: [],
    titleCards: [{ id: 'c1', name: 'Final P&L', mainValue: { formula: '[P&L]-[NEFT Wise Deductions]' } }, { id: 'c2', name: 'P&L', mainValue: { formula: '[P&L]' } }],
  };
  assert.equal(neftLinesPlan(config).steps.length, 1);
  const next = withNeftLinesFixed(config);
  assert.equal(next.titleCards[0].mainValue.formula, '[P&L]+ [NEFT Wise Deductions]');
  assert.equal(next.titleCards[1], config.titleCards[1]);
  assert.equal(neftLinesPlan(next), null);
});
