import test from 'node:test';
import assert from 'node:assert/strict';
import { whiteCardsGreenPlan, withWhiteCardsGreen } from '../lib/profitLoss/whiteCardsGreen.js';

test('white title cards turn green with white text; coloured ones stay', () => {
  const config = { titleCards: [
    { id: 'a', name: 'A', bgColor: '', textColor: '' },
    { id: 'b', name: 'B', bgColor: '#FFFFFF', textColor: '#000000' },
    { id: 'c', name: 'C', bgColor: '#ff0000', textColor: '#ffffff' },
    { id: 'd', name: 'D' },
  ] };
  assert.match(whiteCardsGreenPlan(config).steps[0], /A, B, D/);
  const next = withWhiteCardsGreen(config);
  assert.deepEqual(next.titleCards.map((c) => `${c.bgColor}/${c.textColor}`), ['#16a34a/#ffffff', '#16a34a/#ffffff', '#ff0000/#ffffff', '#16a34a/#ffffff']);
  assert.equal(whiteCardsGreenPlan(next), null);
});
