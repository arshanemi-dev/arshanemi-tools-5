import test from 'node:test';
import assert from 'node:assert/strict';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';
import { resolveTemplate } from '../lib/profitLoss/resolveTemplate.js';
import { withoutHeaders } from '../lib/profitLoss/headerUsage.js';
import { marketplaceColumnsPlan, siteOnlyPlan, withSiteOnly, withoutMarketplaceColumns } from '../lib/profitLoss/tabCleanups.js';

const H = (id, name, extra = {}) => ({ id, name, type: 'text', ...extra });
const base = () => ({
  marketplaces: [{ id: 'mp_m', name: 'Meesho' }, { id: 'mp_f', name: 'Flipkart' }],
  headers: [
    H('hdr_status', 'Status'), H('hdr_ms', 'Meesho_Status', { marketplaceLink: { marketplaceId: 'mp_m', headerId: 'hdr_status' } }),
    H('hdr_fs', 'Flipkart_Status', { marketplaceLink: { marketplaceId: 'mp_f', headerId: 'hdr_status' } }),
    H('hdr_loose', 'Meesho_Old Column'), // named so, no link
    H('hdr_site', 'Site Id'), H('hdr_amt', 'Site Amount', { type: 'number', format: 'money' }),
    H(RESERVED_HEADER_IDS.transactionId, 'Transaction-Id'),
  ],
  overviewTabs: [
    { id: 'ov_m', name: 'Meesho', hierarchyHeaderIds: ['hdr_status'], headerIds: ['hdr_ms', 'hdr_fs', 'hdr_loose', 'hdr_amt'], totals: { hdr_ms: { mode: 'none' }, hdr_amt: { mode: 'sum' } }, headerColors: { hdr_fs: { bgColor: '#ff0000' } } },
    { id: 'ov_q', name: 'Quick P&L', hierarchyHeaderIds: ['hdr_status'], headerIds: ['hdr_ms'] },
    { id: 'ov_s', name: 'Site Settlement', hierarchyHeaderIds: [RESERVED_HEADER_IDS.transactionId], headerIds: ['hdr_site', 'hdr_amt'] },
  ],
});

test('marketplace tabs lose their Meesho_ / Flipkart_ columns — other tabs and the headers stay', () => {
  const c = base();
  const plan = marketplaceColumnsPlan(c);
  assert.deepEqual(plan.tabs.map((t) => [t.name, t.ids]), [['Meesho', ['hdr_ms', 'hdr_fs', 'hdr_loose']]]);
  const next = withoutMarketplaceColumns(c, plan);
  const m = next.overviewTabs.find((t) => t.id === 'ov_m');
  assert.deepEqual(m.headerIds, ['hdr_amt']);
  assert.deepEqual(m.totals, { hdr_amt: { mode: 'sum' } });
  assert.deepEqual(m.headerColors, {});
  assert.deepEqual(next.overviewTabs.find((t) => t.id === 'ov_q').headerIds, ['hdr_ms']);
  assert.equal(next.headers.length, c.headers.length);
  assert.equal(marketplaceColumnsPlan(next), null);
});

test('Site Settlement: only lines with a Site Id — order lines never', () => {
  const c = base();
  const plan = siteOnlyPlan(c);
  const next = withSiteOnly(c, plan);
  assert.deepEqual(next.overviewTabs.find((t) => t.id === 'ov_s').requiredHeaderIds, ['hdr_site']);
  assert.equal(siteOnlyPlan(next), null);
  const line = (rowId, site, amt) => ({ rowId, company: 'Flipkart_A', sku: '', platform: 'flipkart', orderDate: '2026-11-01', orderId: site ? `NONORDER:${rowId}` : rowId, meta: { 'Transaction-Id': 'NEFT1', 'Site Id': site, 'Site Amount': amt } });
  const rows = [line('o1', '', 100), line('o2', '', 200), line('a1', 'C1', -10), line('a2', 'C2', -5)];
  const before = resolveTemplate(c, { canonicalRows: rows }).overviews.ov_s;
  assert.equal(before.tree.reduce((s, n) => s + n.rowCount, 0), 4);
  const after = resolveTemplate(next, { canonicalRows: rows }).overviews.ov_s;
  assert.deepEqual(after.tree.map((n) => [n.cells.hdr_site.raw, n.rowCount]).sort(), [['C1', 1], ['C2', 1]]);
  // A required header deleted → it goes from the list too.
  assert.deepEqual(withoutHeaders(next, ['hdr_site']).overviewTabs.find((t) => t.id === 'ov_s').requiredHeaderIds, []);
});

test('Site headers renamed — their Flipkart headers and the formulas using them follow; done once', async () => {
  const { siteRenamePlan, withSiteRenamed } = await import('../lib/profitLoss/tabCleanups.js');
  const c = base();
  c.headers.push(H('hdr_fsite', 'Flipkart_Site Id', { marketplaceLink: { marketplaceId: 'mp_f', headerId: 'hdr_site' } }));
  c.headers.push(H('hdr_type', 'Site Type'));
  c.titleCards = [{ id: 'tc', name: 'NEFT Amount', mainValue: { type: 'formula', formula: '[Site Amount]' }, description: 'Every line added up (Site Amount).' }];
  const plan = siteRenamePlan(c);
  assert.equal(plan.problem, '');
  const next = withSiteRenamed(c, plan);
  const name = (id) => next.headers.find((h) => h.id === id).name;
  assert.deepEqual([name('hdr_site'), name('hdr_fsite'), name('hdr_type'), name('hdr_amt')], ['Deduction Id', 'Flipkart_Deduction Id', 'NEFT Sheet/Id', 'NEFT Wise Settlement']);
  assert.equal(next.titleCards[0].mainValue.formula, '[NEFT Wise Settlement]');
  assert.equal(next.titleCards[0].description, 'Every line added up (NEFT Wise Settlement).');
  assert.equal(siteRenamePlan(next), null);
  // Site Settlement's "only lines with a Deduction Id" still finds it.
  assert.ok(siteOnlyPlan(next));
});
