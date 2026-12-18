import test from 'node:test';
import assert from 'node:assert/strict';
import { headerPickerOptions, shownHeaderOptions } from '../lib/profitLoss/headerUsage.js';

test('header lists show Our Headers only until switched on; a picked one always stays', () => {
  const headers = [
    { id: 'a', name: 'Net Sales', source: 'manual' },
    { id: 'b', name: 'Meesho_Net Sales', source: 'manual', marketplaceLink: { headerId: 'a', marketplaceId: 'm' } },
    { id: 'c', name: 'Order Status', source: 'extracted' },
  ];
  const opts = headerPickerOptions(headers);
  assert.deepEqual(opts.map((o) => !!o.extra), [false, true, true]);
  assert.deepEqual(shownHeaderOptions(opts, false).map((o) => o.id), ['a']);
  assert.deepEqual(shownHeaderOptions(opts, false, ['b']).map((o) => o.id), ['a', 'b']);
  assert.deepEqual(shownHeaderOptions(opts, true).map((o) => o.id), ['a', 'b', 'c']);
});
