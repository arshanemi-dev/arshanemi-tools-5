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
