import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finalPlFixPlan, withFinalPlFix } from '@/lib/profitLoss/finalPlFix';
import { withHeadersRenamed } from '@/lib/profitLoss/headerUsage';

const link = (headerId, marketplaceId) => ({ marketplaceLink: { headerId, marketplaceId } });
const h = (id, name, extra = {}) => ({ id, name, type: 'number', formula: '', ...extra });

// A small template shaped like the live one: P&L and Final P&L, each with a
// Meesho and a Flipkart header; Final P&L's only copy P&L's.
function template() {
  return {
    headers: [
      h('pl', 'P&L', { fromHeaders: ['ms_pl', 'fk_pl'] }),
      h('ms_pl', 'Meesho_P&L', { type: 'formula', formula: '[Meesho_Settled]', ...link('pl', 'ms') }),
      h('fk_pl', 'Flipkart_P&L', { type: 'formula', formula: '[Flipkart_Settled]', ...link('pl', 'fk') }),
      h('fpl', 'Final P&L', { formula: '=[Meesho_Final P&L]', fromHeaders: ['ms_fpl', 'fk_fpl'], combine: 'sum' }),
      h('ms_fpl', 'Meesho_Final P&L', { type: 'formula', formula: '[Meesho_P&L]', ...link('fpl', 'ms') }),
      h('fk_fpl', 'Flipkart_Final P&L', { type: 'formula', formula: '[Flipkart_P&L]', ...link('fpl', 'fk') }),
      h('ms_pct', 'Meesho_Profit Contribution %', { type: 'formula', formula: '([Meesho_Final P&L]*100)/TOTAL([Meesho_Final P&L])' }),
      h('ads', 'Final P&L After Ads', { type: 'formula', formula: '[Final P&L]-[Ads Cost]', fromHeaders: ['ms_ads', 'fk_ads'] }),
      h('ms_ads', 'Meesho_Final P&L After Ads', link('ads', 'ms')),
      h('fk_ads', 'Flipkart_Final P&L After Ads', { type: 'formula', formula: '[Flipkart_Final P&L]-SUM([Flipkart_Ads Cost])', ...link('ads', 'fk') }),
    ],
    titleCards: [{ id: 'c1', name: 'Card', mainValue: { formula: 'SUM([Flipkart_Final P&L])' } }],
    tabs: [],
    graphs: [],
    overviewTabs: [{ id: 'ov', name: 'Meesho', headerIds: ['fpl', 'ms_fpl', 'ms_pl'], totals: { ms_pct: { mode: 'formula', formula: '[Meesho_Final P&L]/2' } } }],
    marketplaces: [],
  };
}

test('Final P&L becomes [P&L]; its marketplace headers and the Flipkart / Myntra After Ads ones go', () => {
  const plan = finalPlFixPlan(template());
  assert.equal(plan.problem, '');
  assert.deepEqual(plan.remove.map((x) => x.name).sort(), ['Flipkart_Final P&L', 'Flipkart_Final P&L After Ads', 'Meesho_Final P&L'].sort());

  const out = withFinalPlFix(template());
  const byName = new Map(out.headers.map((x) => [x.name, x]));
  assert.deepEqual(['Meesho_Final P&L', 'Flipkart_Final P&L', 'Flipkart_Final P&L After Ads'].filter((n) => byName.has(n)), []);
  assert.equal(byName.get('Final P&L').type, 'formula');
  assert.equal(byName.get('Final P&L').formula, '[P&L]');
  assert.deepEqual(byName.get('Final P&L').fromHeaders, []);
  // what used them now uses that marketplace's P&L — formulas, Title Cards, Total rules
  assert.equal(byName.get('Meesho_Profit Contribution %').formula, '([Meesho_P&L]*100)/TOTAL([Meesho_P&L])');
  assert.equal(out.titleCards[0].mainValue.formula, 'SUM([Flipkart_P&L])');
  assert.equal(out.overviewTabs[0].totals.ms_pct.formula, '[Meesho_P&L]/2');
  // gone from the tab's picks too; the rest stays
  assert.deepEqual(out.overviewTabs[0].headerIds, ['fpl', 'ms_pl']);
  assert.ok(byName.has('Meesho_Final P&L After Ads'), 'only the Flipkart / Myntra After Ads headers go');
  assert.deepEqual(byName.get('Final P&L After Ads').fromHeaders, ['ms_ads']);
  assert.equal(byName.get('Final P&L After Ads').formula, '[Final P&L]-[Ads Cost]');

  assert.equal(finalPlFixPlan(out), null, 'done → nothing left to do, the banner goes');
  assert.equal(withFinalPlFix(out), out);
});

test('refused while a header that goes is still used by something that stays', () => {
  const cfg = template();
  cfg.headers.push(h('x', 'Uses After Ads', { type: 'formula', formula: '[Flipkart_Final P&L After Ads]*2' }));
  const plan = finalPlFixPlan(cfg);
  assert.match(plan.problem, /Uses After Ads/);
  assert.equal(withFinalPlFix(cfg, plan), cfg, 'nothing changes');
});

test('refused when a marketplace has no P&L header to switch to', () => {
  const cfg = template();
  cfg.headers = cfg.headers.filter((x) => x.id !== 'fk_pl');
  assert.match(finalPlFixPlan(cfg).problem, /Flipkart_Final P&L/);
});

test('no Final P&L → nothing to do', () => {
  assert.equal(finalPlFixPlan({ headers: [h('a', 'Cancelled')] }), null);
});

test('a rename still rewrites every formula after the formula-switch helper split out', () => {
  const out = withHeadersRenamed(template(), new Map([['ms_pl', 'Meesho_PL']]));
  const byId = new Map(out.headers.map((x) => [x.id, x]));
  assert.equal(byId.get('ms_pl').name, 'Meesho_PL');
  assert.equal(byId.get('ms_fpl').formula, '[Meesho_PL]');
});
