import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutOldFormulas } from '../lib/profitLoss/oldFormulas.js';

test('a formula left on a header that is not a Formula header is cleared; the ones in use stay', () => {
  const used = { id: 'a', name: 'Dispatch', type: 'formula', formula: '[All]-[Cancelled]' };
  const config = { tabs: [], headers: [used, { id: 'b', name: 'All', type: 'number', formula: '=[Meesho_All]', fromHeaders: ['m'] }] };
  const next = withoutOldFormulas(config);
  assert.equal(next.headers[0], used);
  assert.deepEqual(next.headers[1], { id: 'b', name: 'All', type: 'number', formula: '', fromHeaders: ['m'] });
  assert.equal(withoutOldFormulas(next), next); // nothing left to clear
});
