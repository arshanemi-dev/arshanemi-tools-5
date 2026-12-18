import test from 'node:test';
import assert from 'node:assert/strict';
import { searchWords, textsMatch } from '../lib/profitLoss/tableSearch.js';

test('search words: lower case, split on spaces, blank = none', () => {
  assert.deepEqual(searchWords('  Meesho   ORD12 '), ['meesho', 'ord12']);
  assert.deepEqual(searchWords(''), []);
  assert.deepEqual(searchWords(null), []);
});

test('a row matches when every word is in some cell, any order, any case', () => {
  const row = ['Meesho_Brand', 'ORD-12345', '₹1,250.00', null];
  assert.equal(textsMatch([], row), true);
  assert.equal(textsMatch(searchWords('meesho'), row), true);
  assert.equal(textsMatch(searchWords('12345 brand'), row), true);
  assert.equal(textsMatch(searchWords('1,250'), row), true);
  assert.equal(textsMatch(searchWords('meesho flipkart'), row), false);
});

test('marks only the matched letters, any case; touching finds join', async () => {
  const { markParts } = await import('../lib/profitLoss/tableSearch.js');
  assert.deepEqual(markParts('Meesho_Brand', ['brand']), [{ text: 'Meesho_', hit: false }, { text: 'Brand', hit: true }]);
  assert.deepEqual(markParts('abcabc', ['bc', 'ca']), [{ text: 'a', hit: false }, { text: 'bcabc', hit: true }]);
  assert.deepEqual(markParts('Flipkart', ['zz']), [{ text: 'Flipkart', hit: false }]);
  assert.deepEqual(markParts('Flipkart', []), [{ text: 'Flipkart', hit: false }]);
});
