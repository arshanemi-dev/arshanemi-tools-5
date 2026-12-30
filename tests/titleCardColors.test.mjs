import test from 'node:test';
import assert from 'node:assert/strict';
import { titleCardColorsPlan, withTitleCardColors } from '../lib/profitLoss/titleCardColors.js';
import { cardStyle } from '../lib/profitLoss/cardStyle.js';

test('every Title Card gets #1565C0 and white text; nothing else changes; a second Apply does nothing', () => {
  const config = { tabs: [{ id: 't' }], titleCards: [
    { id: 'a', name: 'A', order: 3, bgColor: '#96d6ae', textColor: '#000000' },
    { id: 'b', name: 'B', bgColor: '', textColor: '' },
    { id: 'c', name: 'C', bgColor: '#0f0f34', textColor: '#ffffff' },
    { id: 'd', name: 'D', bgColor: '#1565C0', textColor: '#FFFFFF' },
  ] };
  const before = structuredClone(config);
  assert.match(titleCardColorsPlan(config).title, /#1565C0, white text \(3\)/);
  const next = withTitleCardColors(config);
  for (const c of next.titleCards) assert.deepEqual([c.bgColor.toLowerCase(), c.textColor.toLowerCase()], ['#1565c0', '#ffffff']);
  assert.equal(next.titleCards[0].order, 3);
  assert.equal(next.titleCards[3], config.titleCards[3]);
  assert.equal(next.tabs, config.tabs);
  assert.deepEqual(config, before, 'the config given is not changed');
  assert.equal(cardStyle(next.titleCards[0].bgColor, next.titleCards[0].textColor).dark, true);
  assert.equal(titleCardColorsPlan(next), null);
  assert.equal(withTitleCardColors(next), next);
  assert.equal(titleCardColorsPlan({}), null);
});
