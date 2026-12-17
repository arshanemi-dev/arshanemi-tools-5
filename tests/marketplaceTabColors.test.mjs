import test from 'node:test';
import assert from 'node:assert/strict';
import { colorKindOf, marketplaceTabColorsPlan, withMarketplaceTabColors } from '../lib/profitLoss/marketplaceTabColors.js';

test('tax, MP fees and shipping headers are told apart — a P&L is none of them', () => {
  assert.equal(colorKindOf('Tax Ledger'), 'tax');
  assert.equal(colorKindOf('TCS In'), 'tax');
  assert.equal(colorKindOf('Marketplace GST In'), 'tax');
  assert.equal(colorKindOf('MP Fees Order Wise'), 'fees');
  assert.equal(colorKindOf('FL MP Fees Rebate'), 'fees');
  assert.equal(colorKindOf('Shipping Cost'), 'shipping');
  assert.equal(colorKindOf('P&L Before Tax'), null);
  assert.equal(colorKindOf('Net Sales'), null);
});

test('only the marketplace tabs are coloured, and the Apply then has nothing left', () => {
  const headers = [{ id: 'a', name: 'Tax Ledger' }, { id: 'b', name: 'MP Fees Order Wise' }, { id: 'c', name: 'Shipping Cost' }, { id: 'd', name: 'P&L Before Tax' }];
  const config = {
    headers,
    marketplaces: [{ id: 'fk', name: 'Flipkart' }],
    overviewTabs: [{ id: 'o1', name: 'Flipkart', headerIds: ['a', 'b', 'c', 'd'] }, { id: 'o2', name: 'Banking', headerIds: ['a'] }],
  };
  assert.equal(marketplaceTabColorsPlan(config).steps.length, 3);
  const next = withMarketplaceTabColors(config);
  assert.deepEqual(next.overviewTabs[0].headerColors, { a: { bgColor: '#facc15', textColor: '' }, b: { bgColor: '#ff0000', textColor: '' }, c: { bgColor: '#f97316', textColor: '' } });
  assert.equal(next.overviewTabs[1].headerColors, undefined);
  assert.equal(marketplaceTabColorsPlan(next), null);
});
