import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finalPlFixPlan, withFinalPlFix } from '@/lib/profitLoss/finalPlFix';
import { SKIP_KEY, withHeadersRenamed, withoutHeaders } from '@/lib/profitLoss/headerUsage';
import { linkedHeadersOf, withAllMarketplaceHeaders, withMarketplaceHeaderAdded } from '@/lib/profitLoss/marketplaceHeaderLinks';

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
    marketplaces: [{ id: 'ms', name: 'Meesho', fileSlots: [] }, { id: 'fk', name: 'Flipkart', fileSlots: [] }],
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

test('the deleted ones stay deleted: the editor’s fill-in of missing marketplace headers skips them', () => {
  const out = withFinalPlFix(template());
  const byName = new Map(out.headers.map((x) => [x.name, x]));
  assert.deepEqual(byName.get('Final P&L')[SKIP_KEY].sort(), ['fk', 'ms']);
  assert.deepEqual(byName.get('Final P&L After Ads')[SKIP_KEY], ['fk']);
  const filled = withAllMarketplaceHeaders(out); // what every edit and save runs
  assert.equal(linkedHeadersOf(filled.headers, 'fpl').size, 0);
  assert.deepEqual([...linkedHeadersOf(filled.headers, 'ads').keys()], ['ms']);
  assert.equal(finalPlFixPlan(filled), null, 'nothing comes back → the banner stays gone');
});

test('a deleted marketplace row of any Our Header stays deleted until it is made again', () => {
  const cfg = {
    headers: [
      h('c', 'Cancelled', { fromHeaders: ['c_ms', 'c_fk'] }),
      h('c_ms', 'Meesho_Cancelled', link('c', 'ms')),
      h('c_fk', 'Flipkart_Cancelled', link('c', 'fk')),
    ],
    marketplaces: [{ id: 'ms', name: 'Meesho', fileSlots: [] }, { id: 'fk', name: 'Flipkart', fileSlots: [] }],
  };
  const gone = withAllMarketplaceHeaders(withoutHeaders(cfg, ['c_fk']));
  assert.deepEqual([...linkedHeadersOf(gone.headers, 'c').keys()], ['ms']);
  assert.deepEqual(gone.headers.find((x) => x.id === 'c')[SKIP_KEY], ['fk']);
  // "+ Marketplace" makes it again — and it is off the list
  const back = withMarketplaceHeaderAdded(gone, 'c', 'fk').config;
  assert.deepEqual([...linkedHeadersOf(back.headers, 'c').keys()].sort(), ['fk', 'ms']);
  assert.equal(back.headers.find((x) => x.id === 'c')[SKIP_KEY], undefined);
  // deleting the Our Header itself takes its rows with it — nothing to remember
  assert.equal(withoutHeaders(cfg, ['c', 'c_ms', 'c_fk']).headers.length, 0);
});

test('the broken Flipkart_Net Sales formula is put right — only that exact text', () => {
  const broken = 'IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_Dispatch Amount])+SUM([Flipkart_Return Amount]), 1/0) In])-SUM([Flipkart_TDS In])-SUM([Flipkart_Marketplace GST In])-SUM([Flipkart_Claim Amount]), 1/0)';
  const cfg = { headers: [h('ns', 'Flipkart_Net Sales', { type: 'formula', formula: broken })], marketplaces: [] };
  const plan = finalPlFixPlan(cfg);
  assert.equal(plan.formulaFixes.length, 1);
  assert.deepEqual(plan.remove, []);
  const out = withFinalPlFix(cfg, plan);
  assert.equal(out.headers[0].formula, 'IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_Dispatch Amount])+SUM([Flipkart_Return Amount]), 1/0)');
  assert.equal(finalPlFixPlan(out), null);
  // any other text is the admin's own — left alone
  assert.equal(finalPlFixPlan({ headers: [h('ns', 'Flipkart_Net Sales', { type: 'formula', formula: 'SUM([X])' })] }), null);
});

test('Unsettled Amount / Order count every order not cancelled — only the exact old text, with their descriptions', () => {
  const was = {
    'Meesho_Unsettled Order': 'IF(COUNT([Account Name], "Meesho*") > 0, COUNTUNIQUE([Order-Id], [Transaction-Id], "=", [Meesho_Status], "Delivered"), 1/0)',
    'Myntra_Unsettled Amount': 'IF(COUNT([Account Name], "Myntra*") > 0, SUM([Myntra_Dispatch Amount], [Transaction-Id], "=", [Myntra_Status], "C", [Myntra_Return Type], "="), 1/0)',
  };
  const cfg = {
    headers: [
      h('mo', 'Meesho_Unsettled Order', { type: 'formula', formula: was['Meesho_Unsettled Order'], description: 'Delivered orders the marketplace has not paid yet — no Transaction-Id.' }),
      h('ya', 'Myntra_Unsettled Amount', { type: 'formula', formula: was['Myntra_Unsettled Amount'] }),
      h('fo', 'Flipkart_Unsettled Order', { type: 'formula', formula: 'COUNTUNIQUE([Order-Id])', description: 'My own words' }),
      h('uo', 'Unsettled Order', { description: 'Delivered orders the marketplace has not paid yet — no Transaction-Id.' }),
    ],
    marketplaces: [],
  };
  const plan = finalPlFixPlan(cfg);
  assert.deepEqual(plan.formulaFixes.map((x) => x.header.name), ['Meesho_Unsettled Order', 'Myntra_Unsettled Amount']);
  assert.deepEqual(plan.descriptionFixes.map((x) => x.header.name), ['Unsettled Order', 'Meesho_Unsettled Order']);
  assert.equal(plan.problem, '');
  const out = withFinalPlFix(cfg, plan);
  const by = (id) => out.headers.find((x) => x.id === id);
  assert.equal(by('mo').formula, 'IF(COUNT([Account Name], "Meesho*") > 0, COUNTUNIQUE([Order-Id], [Transaction-Id], "=", [Meesho_Status], "<>Cancelled"), 1/0)');
  assert.equal(by('ya').formula, 'IF(COUNT([Account Name], "Myntra*") > 0, SUM([Myntra_Dispatch Amount], [Transaction-Id], "=", [Myntra_Status], "<>F"), 1/0)');
  assert.match(by('mo').description, /not counting cancelled/);
  assert.match(by('uo').description, /not counting cancelled/);
  // the admin's own formula and words are left alone
  assert.equal(by('fo').formula, 'COUNTUNIQUE([Order-Id])');
  assert.equal(by('fo').description, 'My own words');
  assert.equal(finalPlFixPlan(out), null);
});
