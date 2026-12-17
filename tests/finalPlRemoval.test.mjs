import test from 'node:test';
import assert from 'node:assert/strict';
import { finalPlRemovalPlan, withFinalPlRemoved } from '../lib/profitLoss/finalPlRemoval.js';

const config = () => ({
  marketplaces: [{ id: 'm', name: 'Meesho', fileSlots: [{ id: 's', mappings: [{ sheet: 'P', headerId: 'mfa', sheetHeader: 'X' }, { sheet: 'P', headerId: 'pl', sheetHeader: 'Y' }] }] }],
  headers: [
    { id: 'pl', name: 'P&L', type: 'number' },
    { id: 'fp', name: 'Final P&L', type: 'formula', formula: '[P&L]' },
    { id: 'fa', name: 'Final P&L After Ads', type: 'formula', formula: '[Final P&L]-[Ads Cost]', fromHeaders: ['mfa'] },
    { id: 'mfa', name: 'Meesho_Final P&L After Ads', type: 'number', marketplaceLink: { marketplaceId: 'm', headerId: 'fa' } },
    { id: 'pc', name: 'Profit Contribution %', type: 'formula', formula: '[Final P&L]/TOTAL([Final P&L])' },
  ],
  titleCards: [
    { id: 'c1', name: 'Final P&L', mainValue: { type: 'formula', formula: '[Final P&L]' } },
    { id: 'c2', name: 'Final P&L After Ads', mainValue: { type: 'formula', formula: '[Final P&L After Ads]' } },
    { id: 'c3', name: 'Avg P&L / Order', mainValue: { type: 'formula', formula: '[Final P&L]/[Dispatch Order]' } },
  ],
  tabs: [],
  overviewTabs: [{ id: 'o', name: 'Quick P&L', hierarchyHeaderIds: ['pl'], headerIds: ['fp', 'fa', 'pc'], titleCardIds: ['c1', 'c2', 'c3'], totals: { fp: { mode: 'sum' }, pc: { mode: 'formula', formula: '[Final P&L]/[Dispatch Order]' } } }],
});

test('Final P&L + Final P&L After Ads deleted with their marketplace headers and cards; what used Final P&L uses P&L', () => {
  const c = config();
  const plan = finalPlRemovalPlan(c);
  assert.equal(plan.problem, '');
  const next = withFinalPlRemoved(c, plan);
  assert.deepEqual(next.headers.map((h) => h.id), ['pl', 'pc']);
  assert.equal(next.headers.find((h) => h.id === 'pc').formula, '[P&L]/TOTAL([P&L])');
  assert.deepEqual(next.titleCards.map((t) => [t.id, t.mainValue.formula]), [['c3', '[P&L]/[Dispatch Order]']]);
  const o = next.overviewTabs[0];
  assert.deepEqual(o.headerIds, ['pc']);
  assert.deepEqual(o.titleCardIds, ['c3']);
  assert.deepEqual(Object.keys(o.totals), ['pc']);
  assert.equal(o.totals.pc.formula, '[P&L]/[Dispatch Order]');
  assert.deepEqual(next.marketplaces[0].fileSlots[0].mappings.map((m) => m.headerId), ['pl']);
  assert.equal(finalPlRemovalPlan(next), null);
});
