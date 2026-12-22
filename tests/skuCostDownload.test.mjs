import test from 'node:test';
import assert from 'node:assert/strict';
import { costKey, costKeyParts, marketplaceCostSheet, sheetCostChanges, staleAccountCosts } from '../lib/profitLoss/skuCosts.js';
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

const sized = (r) => r.meta?.size || '';
const sizedRows = [
  row('MS-1', 'Meesho_Barmeto', { meta: { size: 'M' } }),
  row('MS-1', 'Meesho_Barmeto', { meta: { size: 'M' } }), // same item again — one sheet row
  row('MS-1', 'Meesho_Second', { meta: { size: 'L' } }),
  row('MS-1', 'Meesho_Gone', { meta: { size: 'L' } }), // account deleted
  row('BOTH', 'Meesho_Barmeto'), // no size in the file
  row('BOTH', 'Flipkart_Barmeto'),
  row('FK-1', 'Flipkart_Barmeto'),
  row('OLD', '', { platform: 'meesho' }), // saved before rows had an Account Name
];
const accounts = ['Meesho_Barmeto', 'meesho_second', 'Flipkart_Barmeto'];

test('Meesho\'s sheet: one filled row per SKU + Size + Account Name its orders have', () => {
  const { keys, costs: picked } = marketplaceCostSheet(sizedRows, costs, 'Meesho', sized, { accounts });
  assert.deepEqual(readable(keys), ['BOTH · Meesho_Barmeto', 'MS-1 · L · Meesho_Second', 'MS-1 · M · Meesho_Barmeto', 'OLD']);
  // Each row shows the price its orders use now: the most exact one saved.
  assert.deepEqual(picked[costKey('MS-1', 'Meesho_Barmeto', 'M')], { cogs: 101 }); // its size's (size beats account — priceKeys)
  assert.deepEqual(picked[costKey('MS-1', 'Meesho_Second', 'L')], { cogs: 100 }); // the SKU's
  assert.deepEqual(picked[costKey('BOTH', 'Meesho_Barmeto')], { cogs: 50 });
  // No saved-only costs, nothing of Flipkart's, nothing of a deleted account.
  assert.equal(Object.keys(picked).some((k) => /PRICED-ONLY|NOWHERE|flipkart|gone/i.test(k)), false);
});

test('without an account list nothing is left out for being deleted', () => {
  const { keys } = marketplaceCostSheet(sizedRows, costs, 'Meesho', sized);
  assert.equal(readable(keys).includes('MS-1 · L · Meesho_Gone'), true);
});

test('Flipkart\'s sheet has only Flipkart\'s', () => {
  const { keys, costs: picked } = marketplaceCostSheet(sizedRows, costs, 'Flipkart', sized, { accounts });
  assert.deepEqual(readable(keys), ['BOTH · Flipkart_Barmeto', 'FK-1 · Flipkart_Barmeto']);
  assert.deepEqual(picked[costKey('BOTH', 'Flipkart_Barmeto')], { cogs: 55 });
  assert.deepEqual(picked[costKey('FK-1', 'Flipkart_Barmeto')], { cogs: 75 });
});

test('a marketplace with nothing yet gets an empty sheet', () => {
  assert.deepEqual(marketplaceCostSheet(rows, costs, 'Myntra'), { keys: [], costs: {} });
  assert.deepEqual(marketplaceCostSheet([], {}, 'Meesho'), { keys: [], costs: {} });
});

test('uploading the sheet back saves only what was changed', () => {
  const k = costKey('MS-1', 'Meesho_Second', 'L');
  const own = costKey('MS-1', 'Meesho_Barmeto');
  const changes = sheetCostChanges({
    [k]: { cogs: 100, otherExpense: null }, // as downloaded (the SKU's price), nothing typed
    [costKey('BOTH', 'Meesho_Barmeto')]: { cogs: 60 }, // changed → saved for that row
    [own]: { cogs: null }, // its own price emptied → cleared
  }, costs);
  assert.deepEqual(changes, { [costKey('BOTH', 'Meesho_Barmeto')]: { cogs: 60 }, [own]: { cogs: null } });
});

test('costs of an account that no longer exists are deleted', () => {
  const saved = { ...costs, [costKey('MS-1', 'Meesho_Gone', 'L')]: { cogs: 5 } };
  const stale = staleAccountCosts(saved, accounts);
  assert.deepEqual(readable(Object.keys(stale)), ['MS-1 · L · Meesho_Gone']); // meesho_barmeto is Meesho_Barmeto (case-blind)
  assert.equal(Object.values(stale).every((rec) => Object.values(rec).every((v) => v === null)), true);
  assert.deepEqual(staleAccountCosts(saved, []), {}); // list not loaded: delete nothing
});
