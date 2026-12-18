import test from 'node:test';
import assert from 'node:assert/strict';
import { colorFamily, redGreenPlan, withRedGreen } from '../lib/profitLoss/redGreenColors.js';

test('reds and greens are told by their shade — orange, yellow, blue, white are neither', () => {
  for (const c of ['#f02d2d', '#ff0000', '#dc2626', '#ff6b6b']) assert.equal(colorFamily(c), 'red', c);
  for (const c of ['#15a85c', '#16a34a', '#22c55e']) assert.equal(colorFamily(c), 'green', c);
  for (const c of ['#f97316', '#facc15', '#1565c0', '#ffffff', '#fafafa', '#111827', '']) assert.equal(colorFamily(c), null, c);
});

test('every red becomes #ff6b6b and every green #16a34a — cards and column colours', () => {
  const config = {
    titleCards: [{ id: 'a', name: 'A', bgColor: '#15a85c', textColor: '#ffffff' }, { id: 'b', name: 'B', bgColor: '#F02D2D', textColor: '#ffffff' }, { id: 'c', name: 'C', bgColor: '#1565c0' }],
    overviewTabs: [{ id: 'o', name: 'Meesho', headerColors: { x: { bgColor: '#f02d2d', textColor: '' }, y: { bgColor: '#f97316', textColor: '' } } }],
  };
  const next = withRedGreen(config);
  assert.deepEqual(next.titleCards.map((c) => c.bgColor), ['#16a34a', '#ff6b6b', '#1565c0']);
  assert.deepEqual(next.overviewTabs[0].headerColors, { x: { bgColor: '#ff6b6b', textColor: '' }, y: { bgColor: '#f97316', textColor: '' } });
  assert.equal(redGreenPlan(next), null);
});
