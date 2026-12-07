import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFolded, shownGroupRows, toggledFold, withFolds } from '@/lib/profitLoss/foldedRows';

test('Show / Hide on one Our Header folds and opens only that one', () => {
  const folded = toggledFold(new Set(['a']), 'b');
  assert.deepEqual([...folded].sort(), ['a', 'b']);
  assert.deepEqual([...toggledFold(folded, 'a')], ['b']);
});

test('Hide all folds every one given; Show all opens them; the rest stay', () => {
  const start = new Set(['x']);
  const hidden = withFolds(start, ['a', 'b'], true);
  assert.deepEqual([...hidden].sort(), ['a', 'b', 'x']);
  assert.deepEqual([...withFolds(hidden, ['a', 'b'], false)], ['x']);
  assert.equal(withFolds(hidden, ['a'], true), hidden, 'nothing changed → the same Set');
});

test('the stored list is read safely', () => {
  assert.deepEqual([...parseFolded('["hdr_1","hdr_2"]')], ['hdr_1', 'hdr_2']);
  assert.equal(parseFolded(null).size, 0);
  assert.equal(parseFolded('not json').size, 0);
  assert.equal(parseFolded('{"a":1}').size, 0);
  assert.deepEqual([...parseFolded('["hdr_1", 3, ""]')], ['hdr_1']);
});

test('a folded Our Header shows its own row and one summary row in place of its marketplace rows', () => {
  const own = [{ key: 'own' }];
  const market = [{ key: 'm1' }, { key: 'm2' }];
  const summary = { key: 'sum' };
  assert.deepEqual(shownGroupRows({ own, market, folded: false, summary }).map((r) => r.key), ['own', 'm1', 'm2']);
  assert.deepEqual(shownGroupRows({ own, market, folded: true, summary }).map((r) => r.key), ['own', 'sum']);
  assert.deepEqual(shownGroupRows({ own: [], market, folded: true, summary }).map((r) => r.key), ['sum']);
  // nothing to fold → nothing changes
  assert.deepEqual(shownGroupRows({ own, market: [], folded: true, summary }).map((r) => r.key), ['own']);
});
