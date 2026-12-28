import test from 'node:test';
import assert from 'node:assert/strict';
import { cardStyle, shade } from '../lib/profitLoss/cardStyle.js';

test('a card is one flat colour, no gradient or shadow; no colour → white', () => {
  assert.equal(shade('#16a34a', 0), '#16a34a');
  assert.equal(shade('#000000', 0.5), '#808080');
  assert.equal(shade('#ffffff', -0.5), '#808080');
  const green = cardStyle('#16A34A', '#ffffff');
  assert.equal(green.dark, true);
  assert.deepEqual(green.style, { backgroundColor: '#16a34a', borderColor: shade('#16a34a', -0.12) });
  const plain = cardStyle('');
  assert.equal(plain.dark, false);
  assert.deepEqual(plain.style, { backgroundColor: '#ffffff' });
  assert.equal(cardStyle('#facc15').dark, false); // yellow: dark text reads on it
  assert.equal(cardStyle('#1565c0').dark, true); // blue with no text colour: light text
});
