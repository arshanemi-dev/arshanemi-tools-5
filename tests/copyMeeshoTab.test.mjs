import test from 'node:test';
import assert from 'node:assert/strict';
import { copyMeeshoTabPlan, withMeeshoTabCopied } from '../lib/profitLoss/copyMeeshoTab.js';

test('the Meesho tab is copied onto Flipkart / Myntra / Amazon; each keeps its own name, icon, place and marketplace', () => {
  const link = (headerId, marketplaceId) => ({ marketplaceLink: { headerId, marketplaceId } });
  const config = {
    marketplaces: [{ id: 'ms', name: 'Meesho' }, { id: 'fk', name: 'Flipkart' }, { id: 'am', name: 'Amazon' }],
    headers: [{ id: 'a', name: 'Net Sales' }, { id: 'x', name: 'Reason' }, { id: 'xm', name: 'Meesho_Reason', ...link('x', 'ms') }, { id: 'xf', name: 'Flipkart_Reason', ...link('x', 'fk') }],
    overviewTabs: [
      { id: 'o1', name: 'Meesho', icon: 'A', order: 1, marketplaceId: 'ms', headerIds: ['a', 'xm'], titleCardIds: ['c1', 'c2'], headerColors: { a: { bgColor: '#ff0000', textColor: '' }, xm: { bgColor: '#00ff00', textColor: '' } }, totals: { a: { mode: 'sum' } }, hierarchyHeaderIds: ['a'] },
      { id: 'o2', name: 'Flipkart', icon: 'B', order: 2, marketplaceId: 'fk', headerIds: ['a'], titleCardIds: [] },
      { id: 'o3', name: 'Amazon', icon: 'C', order: 3, marketplaceId: 'am', headerIds: [], titleCardIds: [], pendingOnly: true },
    ],
  };
  assert.equal(copyMeeshoTabPlan(config).steps.length, 3);
  const next = withMeeshoTabCopied(config);
  const [, fk, am] = next.overviewTabs;
  assert.deepEqual([fk.id, fk.name, fk.icon, fk.order, fk.marketplaceId], ['o2', 'Flipkart', 'B', 2, 'fk']);
  assert.deepEqual(fk.headerIds, ['a', 'xf']); // Meesho_Reason → Flipkart_Reason
  assert.deepEqual(Object.keys(fk.headerColors), ['a', 'xf']);
  assert.deepEqual(fk.titleCardIds, ['c1', 'c2']);
  assert.deepEqual(am.headerIds, ['a']); // Amazon has no Reason header of its own → left out
  assert.equal(am.pendingOnly, undefined); // what Meesho doesn't have goes
  assert.equal(copyMeeshoTabPlan(next), null);
});
