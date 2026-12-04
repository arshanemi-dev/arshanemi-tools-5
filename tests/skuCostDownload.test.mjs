import test from 'node:test';
import assert from 'node:assert/strict';
import { costKey, costKeyParts, marketplaceCostSheet } from '../lib/profitLoss/skuCosts.js';
import { accountInMarketplace } from '../lib/profitLoss/brands.js';

// Download SKU Cost — only the active marketplace's part
// (lib/profitLoss/skuCosts.js marketplaceCostSheet).

const row = (sku, company, extra = {}) => ({ sku, company, meta: {}, ...extra });
const rows = [
  row('MS-1', 'Meesho_Barmeto'),
  row('MS-1', 'Meesho_Second'),
  row('BOTH', 'Meesho_Barmeto'),
  row('BOTH', 'Flipkart_Barmeto'),
  row('FK-1', 'Flipkart_Barmeto'),
  row('OLD', '', { platform: 'meesho' }), // saved before rows had an Account Name
];
const costs = {
  'MS-1': { cogs: 100 },
  BOTH: { cogs: 50 },
  'FK-1': { cogs: 70 },
  [costKey('MS-1', 'Meesho_Barmeto')]: { cogs: 110 },
  [costKey('BOTH', 'Flipkart_Barmeto')]: { cogs: 55 },
  [costKey('FK-1', 'Flipkart_Barmeto')]: { cogs: 75 },
  [costKey('PRICED-ONLY', 'meesho_barmeto')]: { cogs: 9 }, // priced for a Meesho account, not sold yet
  'PRICED-ONLY': { cogs: 8 },
  'NOWHERE': { cogs: 1 }, // no marketplace has it
  [costKey('MS-1', '', 'M')]: { cogs: 101 }, // a size of a Meesho SKU
};
const readable = (keys) => [...new Set(keys)].map((k) => {
  const p = costKeyParts(k);
  return [p.sku, p.size, p.accountName].filter(Boolean).join(' · ');
}).sort();

test('an Account Name belongs to the marketplace before its "_"', () => {
  assert.equal(accountInMarketplace('Meesho_Barmeto', 'Meesho'), true);
  assert.equal(accountInMarketplace(' meesho_barmeto ', 'MEESHO'), true);
  assert.equal(accountInMarketplace('Flipkart_Barmeto', 'Meesho'), false);
  assert.equal(accountInMarketplace('MeeshoX_Barmeto', 'Meesho'), false);
  assert.equal(accountInMarketplace('', 'Meesho'), false);
  assert.equal(accountInMarketplace('Meesho_Barmeto', ''), false);
});

test('Meesho\'s sheet has only Meesho\'s SKUs, accounts and costs', () => {
  const { keys, costs: picked } = marketplaceCostSheet(rows, costs, 'Meesho');
  assert.deepEqual(readable(keys), ['BOTH', 'BOTH · Meesho_Barmeto', 'MS-1', 'MS-1 · Meesho_Barmeto', 'MS-1 · Meesho_Second', 'OLD']);
  assert.deepEqual(readable(Object.keys(picked)), [
    'BOTH', // sold on Meesho too — its every-account cost is listed
    'MS-1', 'MS-1 · M', 'MS-1 · Meesho_Barmeto',
    'PRICED-ONLY', 'PRICED-ONLY · meesho_barmeto',
  ]);
  // Flipkart's account costs, a Flipkart-only SKU and a SKU nobody has aren't in it.
  assert.equal(Object.keys(picked).some((k) => /flipkart/i.test(k) || k.startsWith('FK-1') || k === 'NOWHERE'), false);
});

test('Flipkart\'s sheet has only Flipkart\'s', () => {
  const { keys, costs: picked } = marketplaceCostSheet(rows, costs, 'Flipkart');
  assert.deepEqual(readable(keys), ['BOTH', 'BOTH · Flipkart_Barmeto', 'FK-1', 'FK-1 · Flipkart_Barmeto']);
  assert.deepEqual(readable(Object.keys(picked)), ['BOTH', 'BOTH · Flipkart_Barmeto', 'FK-1', 'FK-1 · Flipkart_Barmeto']);
});

test('a marketplace with nothing yet gets an empty sheet', () => {
  assert.deepEqual(marketplaceCostSheet(rows, costs, 'Myntra'), { keys: [], costs: {} });
  assert.deepEqual(marketplaceCostSheet([], {}, 'Meesho'), { keys: [], costs: {} });
});
