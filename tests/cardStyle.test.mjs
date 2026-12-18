import test from 'node:test';
import assert from 'node:assert/strict';
import { cardStyle, shade } from '../lib/profitLoss/cardStyle.js';

test('a card\'s 3D look is made from its own colour; no colour → white / grey', () => {
  assert.equal(shade('#16a34a', 0), '#16a34a');
  assert.equal(shade('#000000', 0.5), '#808080');
  assert.equal(shade('#ffffff', -0.5), '#808080');
  const green = cardStyle('#16A34A', '#ffffff');
  assert.equal(green.dark, true);
  assert.match(green.style.backgroundImage, /#16a34a 52%/);
  assert.match(green.style.boxShadow, /rgba\(22, 163, 74, 0\.55\)/);
  const plain = cardStyle('');
  assert.equal(plain.dark, false);
  assert.equal(plain.style.backgroundColor, undefined);
  assert.equal(cardStyle('#facc15').dark, false); // yellow: dark text reads on it
  assert.equal(cardStyle('#1565c0').dark, true); // blue with no text colour: light text
});
