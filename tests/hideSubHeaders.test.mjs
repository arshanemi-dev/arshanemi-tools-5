import test from 'node:test';
import assert from 'node:assert/strict';
import { hideSubHeadersPlan, withSubHeadersHidden } from '../lib/profitLoss/hideSubHeaders.js';

test('every shown marketplace sub header is hidden; Our Headers stay as they are', () => {
  const config = { headers: [
    { id: 'a', name: 'Net Sales' },
    { id: 'b', name: 'Meesho_Net Sales', marketplaceLink: { headerId: 'a', marketplaceId: 'm' } },
    { id: 'c', name: 'Flipkart_Net Sales', marketplaceLink: { headerId: 'a', marketplaceId: 'f' }, isHidden: true },
  ] };
  assert.match(hideSubHeadersPlan(config).title, /\(1\)/);
  const next = withSubHeadersHidden(config);
  assert.deepEqual(next.headers.map((h) => !!h.isHidden), [false, true, true]);
  assert.equal(hideSubHeadersPlan(next), null);
});
