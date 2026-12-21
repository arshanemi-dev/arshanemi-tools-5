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

test('a marketplace tab\'s result counts only its own rows — 0 when that marketplace has none', async () => {
  const { runCalculationTask } = await import('../lib/profitLoss/calculationTasks.js');
  const { makeEmptyGlobalConfig, makeHeader } = await import('../data/templateSchema.js');
  const base = makeEmptyGlobalConfig();
  const h = makeHeader({ name: 'Amount', type: 'number', source: 'manual' });
  const config = {
    ...base,
    headers: [...base.headers, h],
    marketplaceNames: { mp_fk: 'Flipkart', mp_ms: 'Meesho' },
    tabs: [{ id: 'fk', name: 'Flipkart', marketplaceId: 'mp_fk', headerIds: [h.id], titleCardIds: [], graphIds: [] }, { id: 'ms', name: 'Meesho', marketplaceId: 'mp_ms', headerIds: [h.id], titleCardIds: [], graphIds: [] }],
  };
  const rows = [1, 2, 3].map((i) => ({ rowId: `r${i}`, orderId: `O${i}`, sku: 'S', company: 'Flipkart_B', qty: 1, meta: {} }));
  const options = { dateFrom: null, dateTo: null, platform: 'all', company: 'all' };
  const fk = await runCalculationTask('view', { config, activeTabId: 'fk', parts: null, rows, skuCosts: {}, options });
  assert.deepEqual(fk.resolved.tabMarketplace, { name: 'Flipkart', rowCount: 3 });
  const ms = await runCalculationTask('view', { config, activeTabId: 'ms', parts: null, rows, skuCosts: {}, options });
  assert.deepEqual(ms.resolved.tabMarketplace, { name: 'Meesho', rowCount: 0 });
  assert.deepEqual(ms.resolved.companyOptions, ['Flipkart_B']); // the picker still lists every account
});

test('the Account Names filter on a marketplace tab: its own accounts only', async () => {
  const { accountsMarketplace, accountsOnTab } = await import('../lib/profitLoss/tabMarketplace.js');
  const fk = accountsMarketplace(withMarketplaceTabs(config), 'o1');
  assert.deepEqual(fk, { id: 'mp_fk', name: 'Flipkart' });
  assert.equal(accountsMarketplace(config, 'o2').id, 'mp_ms'); // not set to one, but named just like it
  assert.equal(accountsMarketplace(config, 'o3'), null);
  assert.equal(accountsMarketplace(config, '__transactions__'), null);
  assert.deepEqual(accountsOnTab(['Flipkart_A', 'Meesho_A'], fk), ['Flipkart_A']);
  assert.deepEqual(accountsOnTab('Flipkart_A', fk), ['Flipkart_A']);
  assert.equal(accountsOnTab(['Meesho_A'], fk), 'all'); // picked on another tab — this one isn't emptied
  assert.deepEqual(accountsOnTab(['Meesho_A'], null), ['Meesho_A']);
});
