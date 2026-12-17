import test from 'node:test';
import assert from 'node:assert/strict';
import { marketplaceTabsPlan, rowsOfMarketplace, tabMarketplace, withMarketplaceTabs } from '../lib/profitLoss/tabMarketplace.js';

const config = {
  marketplaces: [{ id: 'mp_fk', name: 'Flipkart' }, { id: 'mp_ms', name: 'Meesho' }],
  tabs: [{ id: 't1', name: 'Upload File' }],
  overviewTabs: [{ id: 'o1', name: 'Flipkart' }, { id: 'o2', name: 'meesho ' }, { id: 'o3', name: 'Banking' }],
};

test('the Apply sets each tab named like a marketplace to it, and then has nothing left to do', () => {
  const plan = marketplaceTabsPlan(config);
  assert.equal(plan.steps.length, 2);
  const next = withMarketplaceTabs(config);
  assert.deepEqual(next.overviewTabs.map((t) => t.marketplaceId || ''), ['mp_fk', 'mp_ms', '']);
  assert.equal(next.tabs[0].marketplaceId, undefined);
  assert.equal(marketplaceTabsPlan(next), null);
  assert.deepEqual(tabMarketplace(next, 'o1'), { id: 'mp_fk', name: 'Flipkart' });
  assert.equal(tabMarketplace(next, 'o3'), null);
});

test('a marketplace tab keeps only its own accounts — by Account Name, else the file slot', () => {
  const rows = [
    { company: 'Flipkart_Nirmita' }, { company: 'flipkart_B' }, { company: 'Meesho_Nirmita' },
    { company: 'FlipkartX_B' }, { company: '', src: 'fk_pay::Orders' }, { company: '', src: 'ms_pay::Orders' },
  ];
  const reading = { headers: [{ id: 'h', marketplaceReading: { routing: { slots: { fk_pay: 'mp_fk', ms_pay: 'mp_ms' }, prefixes: [] } } }], marketplaceNames: { mp_fk: 'Flipkart' } };
  const kept = rowsOfMarketplace(rows, { id: 'mp_fk', name: 'Flipkart' }, reading);
  assert.deepEqual(kept, [rows[0], rows[1], rows[4]]);
  assert.equal(rowsOfMarketplace(rows, null, reading), rows); // no marketplace → every row
  // the dashboard's config knows the names through readingConfig
  assert.deepEqual(tabMarketplace({ ...reading, overviewTabs: [{ id: 'o', marketplaceId: 'mp_fk' }] }, 'o'), { id: 'mp_fk', name: 'Flipkart' });
});
