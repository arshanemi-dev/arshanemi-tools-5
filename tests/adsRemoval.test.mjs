import test from 'node:test';
import assert from 'node:assert/strict';
import { adsRemovalPlan, isAdsHeader, withoutAds } from '../lib/profitLoss/adsRemoval.js';

const link = (headerId) => ({ marketplaceLink: { marketplaceId: 'm', headerId } });
const config = () => ({
  marketplaces: [{ id: 'm', name: 'Meesho', fileSlots: [{ id: 's', mappings: [{ sheet: 'Ads Cost', headerId: 'mads', sheetHeader: 'Total' }, { sheet: 'P', headerId: 'ows', sheetHeader: 'X' }] }] }],
  headers: [
    { id: 'ows', name: 'Order Wise Settlement', type: 'number' },
    { id: 'ads', name: 'Ads Cost', type: 'number', primitive: 'adsCost' },
    { id: 'mads', name: 'Meesho_Ads Cost', type: 'number', ...link('ads') },
    { id: 'views', name: 'AD_Views', type: 'number' },
    { id: 'vas', name: 'Value Added Services', type: 'number' },
    { id: 'bank', name: 'Meesho_Bank', type: 'formula', formula: 'IF(1, SUM([Order Wise Settlement])-SUM([Ads Cost]), 1/0)' },
  ],
  titleCards: [
    { id: 'c1', name: 'AD Cost', mainValue: { formula: '[Ads Cost]' }, subValue: { formula: '' } },
    { id: 'c2', name: 'Bank', mainValue: { formula: '[Meesho_Bank]' }, subValue: { formula: '[Ads Cost]' } },
  ],
  tabs: [],
  overviewTabs: [{ id: 'o', name: 'T', headerIds: ['ows', 'ads', 'views'], titleCardIds: ['c1', 'c2'], totals: { ads: { mode: 'sum' }, ows: { mode: 'formula', formula: '[Order Wise Settlement]-[Ads Cost]' } } }],
});

test('every Ads header goes with its marketplace headers; formulas lose "- Ads Cost"; ads cards go; done once', () => {
  assert.equal(isAdsHeader({ name: 'Value Added Services' }), false);
  assert.equal(isAdsHeader({ name: 'Goggle Ads' }), true);
  const c = config();
  const plan = adsRemovalPlan(c);
  assert.equal(plan.problem, '');
  const next = withoutAds(c, plan);
  assert.deepEqual(next.headers.map((h) => h.id), ['ows', 'vas', 'bank']);
  assert.equal(next.headers.find((h) => h.id === 'bank').formula, 'IF(1, SUM([Order Wise Settlement]), 1/0)');
  assert.deepEqual(next.titleCards.map((t) => [t.id, t.subValue.formula]), [['c2', '']]);
  const o = next.overviewTabs[0];
  assert.deepEqual(o.headerIds, ['ows']);
  assert.deepEqual(o.titleCardIds, ['c2']);
  assert.deepEqual(o.totals, { ows: { mode: 'formula', formula: '[Order Wise Settlement]' } });
  assert.deepEqual(next.marketplaces[0].fileSlots[0].mappings.map((m) => m.headerId), ['ows']);
  assert.equal(adsRemovalPlan(next), null);
});
