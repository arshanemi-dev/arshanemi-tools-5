import test from 'node:test';
import assert from 'node:assert/strict';
import { lightCardsPlan, withLightCards } from '../lib/profitLoss/lightCards.js';
import { cardStyle } from '../lib/profitLoss/cardStyle.js';
import { lightness } from '../lib/profitLoss/headerColors.js';

const contrast = (a, b) => { const [x, y] = [lightness(a), lightness(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test('strong cards: their colour at 20%, dark text of the same colour', () => {
  const strong = ['#16a34a', '#ff6b6b', '#f97316', '#1565c0', '#ffff00', '#000000', '#888888'];
  const config = { titleCards: strong.map((bgColor, i) => ({ id: `c${i}`, name: `C${i}`, bgColor, textColor: '#ffffff', order: i })) };
  assert.equal(lightCardsPlan(config).steps.length, strong.length);
  const next = withLightCards(config);
  assert.equal(next.titleCards[0].bgColor, '#d0eddb');
  for (const c of next.titleCards) {
    assert.ok(contrast(c.textColor, c.bgColor) >= 7, `${c.name} reads`);
    assert.equal(cardStyle(c.bgColor, c.textColor).dark, false);
  }
  assert.equal(next.titleCards[3].order, 3);
  assert.equal(lightCardsPlan(next), null, 'Apply once: not made lighter again');
  assert.equal(withLightCards(next), next);
  assert.equal(config.titleCards[0].bgColor, '#16a34a', 'the config given is not changed');
});

test('white, uncoloured and already light cards stay; faint text on a light card turns dark', () => {
  const keep = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B', bgColor: '#FFFFFF', textColor: '#000000' }, { id: 'c', name: 'C', bgColor: '#ffe1e1', textColor: '#7f1d1d' }, { id: 'd', name: 'D', bgColor: '#d0eddb', textColor: '' }];
  assert.equal(lightCardsPlan({ titleCards: keep }), null);
  assert.equal(lightCardsPlan({}), null);
  const [c] = withLightCards({ titleCards: [{ id: 'e', name: 'E', bgColor: '#d0eddb', textColor: '#ffffff' }] }).titleCards;
  assert.equal(c.bgColor, '#d0eddb');
  assert.ok(contrast(c.textColor, c.bgColor) >= 7);
});
