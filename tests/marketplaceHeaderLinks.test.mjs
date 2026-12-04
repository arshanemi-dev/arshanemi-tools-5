import test from 'node:test';
import assert from 'node:assert/strict';
import {
  codeFits, finalHeaderName, linkOf, linkSuggestions, marketplaceHeaderPatch, marketplaceHeaderProblem,
  splitMarketplacePrefix, subHeaderPlan, withHeaderLinked, withMarketplaceHeaderAdded, withMarketplaceHeaderLinks, withOurHeaderAdded,
} from '../lib/profitLoss/marketplaceHeaderLinks.js';
import { withHeaderUpdate } from '../lib/profitLoss/headerUsage.js';
import { withMarketplaceRenamed, withMarketplaceRemoved } from '../lib/profitLoss/versionMarketplaces.js';
import { effectiveConfig } from '../lib/profitLoss/effectiveConfig.js';
import { resolveTemplate } from '../lib/profitLoss/resolveTemplate.js';
import { withoutGraph, withoutTitleCard } from '../lib/profitLoss/sectionItems.js';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';

// Template Settings › Header › New: "Cancelled" is the common header every
// dashboard shows; "Meesho_Cancelled" / "Amazon_Cancelled" are each
// marketplace's own way of working it out, linked to it and always named
// <Marketplace>_<Our Header>.

const ORDER = { id: RESERVED_HEADER_IDS.orderId, name: 'Order Id', type: 'text' };
const STATUS = { id: 'h_status', name: 'Status', type: 'text' };
const CANCELLED = { id: 'h_can', name: 'Cancelled', type: 'number', format: 'int', description: 'Orders cancelled' };
const MEESHO = { id: 'mp_me', name: 'Meesho', fileSlots: [] };
const AMAZON = { id: 'mp_am', name: 'Amazon', fileSlots: [] };

const base = () => ({
  headers: [ORDER, STATUS, CANCELLED],
  titleCards: [],
  graphs: [],
  tabs: [],
  overviewTabs: [],
  headerGroups: [{ id: 'grp_general', name: 'General', kind: 'general', position: 0 }, { id: 'grp_me', name: 'meesho', kind: 'custom', position: 1 }],
  marketplaces: [MEESHO, AMAZON],
});
const byName = (config, name) => config.headers.find((h) => h.name === name);
// Every draft edit goes through the sync (useGlobalTemplateDraft's setConfig).
const edit = (config, fn) => withMarketplaceHeaderLinks(fn(config));

test('the final name is <Marketplace>_<Our Header>', () => {
  assert.equal(finalHeaderName('Meesho', 'Cancelled'), 'Meesho_Cancelled');
  assert.equal(finalHeaderName(' Flipkart ', ' Cancelled '), 'Flipkart_Cancelled');
});

test('making a marketplace header links it, maps it into the Our Header and hides it', () => {
  const { config, header } = withMarketplaceHeaderAdded(base(), CANCELLED.id, MEESHO.id, { formula: 'COUNT([Status], "Cancelled")', description: 'Meesho counts RTO too' });
  assert.equal(header.name, 'Meesho_Cancelled');
  assert.equal(header.type, 'formula');
  assert.equal(header.formula, 'COUNT([Status], "Cancelled")');
  assert.equal(header.isHidden, true);
  assert.equal(header.groupId, 'grp_me'); // the category named like the marketplace
  assert.equal(header.format, 'int'); // the Our Header's
  assert.deepEqual(linkOf(header), { marketplaceId: MEESHO.id, headerId: CANCELLED.id });
  assert.deepEqual(byName(config, 'Cancelled').fromHeaders, [header.id]);
  // a second one for the same marketplace is refused
  assert.match(marketplaceHeaderProblem(config, CANCELLED.id, MEESHO.id), /already has a Meesho header/);
  assert.equal(withMarketplaceHeaderAdded(config, CANCELLED.id, MEESHO.id).header, null);
});

test('a Formula Our Header takes no marketplace headers', () => {
  const config = { ...base(), headers: [...base().headers, { id: 'h_f', name: 'Net', type: 'formula', formula: '[Cancelled]*2' }] };
  assert.match(marketplaceHeaderProblem(config, 'h_f', MEESHO.id), /Formula/);
});

test('renaming the marketplace renames its headers and every formula that names them', () => {
  let config = withMarketplaceHeaderAdded(base(), CANCELLED.id, MEESHO.id, { formula: 'COUNT([Status], "Cancelled")' }).config;
  config = edit(config, (c) => ({
    ...c,
    headers: [...c.headers, { id: 'h_twice', name: 'Twice', type: 'formula', formula: '[Meesho_Cancelled]*2' }],
    titleCards: [{ id: 'tc', name: 'Card', mainValue: { type: 'formula', formula: 'SUM([Meesho_Cancelled])' }, subValue: { type: 'formula', formula: '' } }],
  }));
  config = edit(config, (c) => withMarketplaceRenamed(c, MEESHO.id, 'Meesho India'));
  assert.ok(byName(config, 'Meesho India_Cancelled'));
  assert.equal(byName(config, 'Meesho_Cancelled'), undefined);
  assert.equal(byName(config, 'Twice').formula, '[Meesho India_Cancelled]*2');
  assert.equal(config.titleCards[0].mainValue.formula, 'SUM([Meesho India_Cancelled])');
});

test('renaming the Our Header renames its marketplace headers', () => {
  let config = withMarketplaceHeaderAdded(base(), CANCELLED.id, MEESHO.id, { formula: '1' }).config;
  config = withMarketplaceHeaderAdded(config, CANCELLED.id, AMAZON.id, { formula: '2' }).config;
  config = edit(config, (c) => withHeaderUpdate(c, CANCELLED.id, { name: 'Cancellations' }));
  assert.ok(byName(config, 'Meesho_Cancellations'));
  assert.ok(byName(config, 'Amazon_Cancellations'));
});

test('a link that no longer holds is dropped — the header and its name stay', () => {
  const made = withMarketplaceHeaderAdded(base(), CANCELLED.id, MEESHO.id, { formula: '1' });
  // unmapped from the Our Header (× in the Our Headers column)
  const unmapped = edit(made.config, (c) => withHeaderUpdate(c, CANCELLED.id, { fromHeaders: [] }));
  assert.equal(linkOf(byName(unmapped, 'Meesho_Cancelled')), null);
  // its marketplace deleted
  const gone = edit(made.config, (c) => withMarketplaceRemoved(c, MEESHO.id));
  assert.equal(linkOf(byName(gone, 'Meesho_Cancelled')), null);
  // a sync that changes nothing gives the same object back (no re-render)
  assert.equal(withMarketplaceHeaderLinks(made.config), made.config);
});

test('a final name another header already has is not taken', () => {
  let config = withMarketplaceHeaderAdded(base(), CANCELLED.id, MEESHO.id, { formula: '1' }).config;
  config = edit(config, (c) => ({ ...c, headers: [...c.headers, { id: 'h_other', name: 'Shop_Cancelled', type: 'number' }] }));
  config = edit(config, (c) => withMarketplaceRenamed(c, MEESHO.id, 'Shop'));
  assert.ok(byName(config, 'Meesho_Cancelled')); // kept its old name — the New table flags it
  config = edit(config, (c) => withHeaderUpdate(c, 'h_other', { name: 'Other' }));
  assert.ok(byName(config, 'Shop_Cancelled')); // free again → follows
});

test('older mapped headers are linked by their category, renamed, and formulas follow', () => {
  const old = { id: 'h_ms', name: '&MS Cancelled', type: 'formula', formula: 'COUNT([Status], "Cancelled")', groupId: 'grp_me' };
  const user = { id: 'h_use', name: 'Use', type: 'formula', formula: '[&MS Cancelled]+1' };
  const config0 = { ...base(), headers: [ORDER, STATUS, { ...CANCELLED, fromHeaders: [old.id] }, old, user] };
  const [s] = linkSuggestions(config0);
  assert.equal(s.marketplaceId, MEESHO.id);
  assert.equal(s.to, 'Meesho_Cancelled');
  const config = edit(config0, (c) => withHeaderLinked(c, s.header.id, s.base.id, s.marketplaceId));
  assert.equal(config.headers.find((h) => h.id === 'h_ms').name, 'Meesho_Cancelled');
  assert.equal(byName(config, 'Use').formula, '[Meesho_Cancelled]+1');
  assert.equal(linkSuggestions(config).length, 0);
});

test('a row patch: a formula makes it a Formula, clearing it gives back the Our Header type', () => {
  const header = { id: 'x', type: 'number', format: 'int' };
  assert.deepEqual(marketplaceHeaderPatch(header, CANCELLED, { formula: ' [A] ', description: ' hi ', details: '' }), { description: 'hi', details: '', type: 'formula', formula: '[A]', format: 'int' });
  assert.deepEqual(marketplaceHeaderPatch({ ...header, type: 'formula' }, CANCELLED, {}), { description: '', details: '', type: 'number', formula: '', format: 'int' });
});

test('the dashboard: the Our Header shows the marketplace header value and its own Description there', () => {
  let config = withMarketplaceHeaderAdded(base(), CANCELLED.id, MEESHO.id, { formula: 'COUNT([Status], "Cancelled")', description: 'Meesho: cancelled before dispatch' }).config;
  config = withMarketplaceHeaderAdded(config, CANCELLED.id, AMAZON.id, { formula: 'COUNT([Status], "Canceled")' }).config;
  const { marketplaces: _m, ...global } = config;

  const meesho = effectiveConfig(global, { marketplace: { name: 'Meesho' }, fileSlots: [] }, null, MEESHO.id);
  assert.equal(byName(meesho, 'Cancelled').description, 'Meesho: cancelled before dispatch');
  const amazon = effectiveConfig(global, { marketplace: { name: 'Amazon' }, fileSlots: [] }, null, AMAZON.id);
  assert.equal(byName(amazon, 'Cancelled').description, 'Orders cancelled'); // no own one → the common one

  const statuses = ['Cancelled', 'Delivered', 'Cancelled', 'Delivered'];
  const rows = statuses.map((s, i) => ({
    rowId: `r${i}`, company: 'Meesho_A', sku: 'S1', platform: 'meesho', orderDate: '2026-11-10', orderId: `O${i}`,
    meta: { 'Order Id': `O${i}`, Status: s },
  }));
  const out = resolveTemplate(meesho, { canonicalRows: rows });
  assert.equal(out.tableRows[0].cells[CANCELLED.id].raw, 2);

  // Amazon's dashboard reads Amazon_Cancelled — Meesho's COUNT gives 0 on
  // these rows (a value), and used to win for being first.
  const amazonRows = ['Canceled', 'Canceled', 'Canceled', 'Delivered'].map((s, i) => ({
    rowId: `a${i}`, company: 'Amazon_A', sku: 'S1', platform: 'amazon', orderDate: '2026-11-10', orderId: `A${i}`,
    meta: { 'Order Id': `A${i}`, Status: s },
  }));
  assert.equal(resolveTemplate(amazon, { canonicalRows: amazonRows }).tableRows[0].cells[CANCELLED.id].raw, 3);
  // Without a marketplace picked too: every row is Amazon's (its Account
  // Name), so the row reads Amazon_Cancelled — no longer Meesho's 0 for
  // being first (resolveTemplate computeScope, combineMode.js).
  assert.equal(resolveTemplate(global, { canonicalRows: amazonRows }).tableRows[0].cells[CANCELLED.id].raw, 3);
});

test('deleting a title card or graph takes it off every tab', () => {
  const config = {
    titleCards: [{ id: 'tc1' }, { id: 'tc2' }],
    graphs: [{ id: 'g1' }],
    tabs: [{ id: 't', titleCardIds: ['tc1', 'tc2'], graphIds: ['g1'], layout: { graphs: [{ id: 'g1', span: 2 }] } }],
    overviewTabs: [{ id: 'o', titleCardIds: ['tc1'], graphIds: ['g1'] }],
  };
  const a = withoutTitleCard(config, 'tc1');
  assert.deepEqual(a.titleCards.map((c) => c.id), ['tc2']);
  assert.deepEqual(a.tabs[0].titleCardIds, ['tc2']);
  assert.deepEqual(a.overviewTabs[0].titleCardIds, []);
  const b = withoutGraph(config, 'g1');
  assert.deepEqual(b.graphs, []);
  assert.deepEqual(b.tabs[0].graphIds, []);
  assert.deepEqual(b.tabs[0].layout.graphs, []);
  assert.deepEqual(b.overviewTabs[0].graphIds, []);
});

// ── linked by name: "&MS Cancelled" = Meesho's "Cancelled" ────────────────

test('a marketplace code fits its marketplace: MS = Meesho, FL = Flipkart, MYN = Myntra, AMA = Amazon', () => {
  assert.ok(codeFits('MS', 'Meesho'));
  assert.ok(codeFits('FL', 'Flipkart'));
  assert.ok(codeFits('MYN', 'Myntra'));
  assert.ok(codeFits('AMA', 'Amazon'));
  assert.ok(!codeFits('MS', 'Myntra'));
  assert.ok(!codeFits('AD', 'Amazon'));
  const mps = [{ id: 'me', name: 'Meesho' }, { id: 'fl', name: 'Flipkart' }, { id: 'my', name: 'Myntra' }];
  assert.deepEqual(splitMarketplacePrefix('&MS Cancelled', mps), { marketplaceId: 'me', rest: 'Cancelled' });
  assert.deepEqual(splitMarketplacePrefix('MS_Pending Duration', mps), { marketplaceId: 'me', rest: 'Pending Duration' });
  assert.deepEqual(splitMarketplacePrefix('Meesho_Cancelled', mps), { marketplaceId: 'me', rest: 'Cancelled' });
  assert.deepEqual(splitMarketplacePrefix('&MYN AD_Views', mps), { marketplaceId: 'my', rest: 'AD_Views' });
  assert.equal(splitMarketplacePrefix('AD_Views', mps), null); // AD is no marketplace
  assert.equal(splitMarketplacePrefix('Final P&L', mps), null);
});

const realistic = () => {
  const ours = ['Cancelled', 'All Orders', 'AD_Views', 'Pending Duration'].map((name, i) => ({ id: `b${i}`, name, type: 'number' }));
  const sub = (id, name, extra = {}) => ({ id, name, type: 'formula', formula: '1', ...extra });
  return {
    headers: [
      ORDER, STATUS,
      { ...ours[0], fromHeaders: ['ms_can', 'fl_can', 'ama_can'] },
      { ...ours[1], fromHeaders: ['ms_all'] },
      ours[2],
      ours[3], // nothing mapped into it yet
      sub('ms_can', '&MS Cancelled', { formula: 'COUNT([Status], "Cancelled")' }),
      sub('fl_can', '&FL Cancelled'),
      sub('ama_can', '&AMA Cancelled'), // no Amazon marketplace yet
      sub('ms_all', '&MS All Orders'),
      sub('ms_disp', '&MS Dispatch Order', { formula: '[&MS All Orders]-[&MS Cancelled]' }),
      sub('my_views', '&MYN AD_Views'),
      { id: 'ms_pend', name: 'MS_Pending Duration', type: 'number' },
      { id: 'fl_raw', name: 'FL_ORDERS_Order ID', type: 'alphanumeric' }, // a sheet column — no Our Header "ORDERS_Order ID" yet
      { id: 'my_raw', name: 'MYN_ORDERS_Order ID', type: 'alphanumeric' }, // Myntra's column of the same name
      { id: 'tod', name: 'Turnover', type: 'formula', formula: '[&MS Cancelled]*2' }, // a Formula Our Header
      { id: 'ms_tod', name: 'MS_Turnover', type: 'number' }, // can't go under it
    ],
    titleCards: [],
    tabs: [{ id: 't', headerIds: [], totals: { b0: { mode: 'formula', formula: 'SUM([&MS Cancelled])' } } }],
    overviewTabs: [],
    marketplaces: [{ id: 'me', name: 'Meesho' }, { id: 'fl', name: 'Flipkart' }, { id: 'my', name: 'Myntra' }],
  };
};

test('every header named after a marketplace becomes a sub header of its Our Header (made when missing) — formulas follow', () => {
  const config = withMarketplaceHeaderLinks(realistic());
  const name = (id) => config.headers.find((h) => h.id === id).name;
  assert.equal(name('ms_can'), 'Meesho_Cancelled');
  assert.equal(name('fl_can'), 'Flipkart_Cancelled');
  assert.equal(name('ms_all'), 'Meesho_All Orders');
  assert.equal(name('my_views'), 'Myntra_AD_Views');
  assert.equal(name('ms_pend'), 'Meesho_Pending Duration');
  assert.equal(name('ama_can'), '&AMA Cancelled'); // no Amazon yet — left alone
  // no Our Header by the rest of its name → one is made, once for every marketplace's
  assert.equal(name('fl_raw'), 'Flipkart_ORDERS_Order ID');
  assert.equal(name('my_raw'), 'Myntra_ORDERS_Order ID');
  assert.equal(name('ms_disp'), 'Meesho_Dispatch Order');
  const made = config.headers.find((h) => h.name === 'ORDERS_Order ID');
  assert.equal(made.type, 'alphanumeric');
  assert.deepEqual(made.fromHeaders, ['fl_raw', 'my_raw']);
  assert.equal(linkOf(made), null); // an Our Header — one level up
  assert.equal(config.headers.find((h) => h.name === 'Dispatch Order').type, 'number'); // a Formula's comes out a Number
  // an Our Header that is a Formula takes none — left as it was, and said why
  assert.equal(name('ms_tod'), 'MS_Turnover');
  assert.match(subHeaderPlan(config).skipped.find((x) => x.header.id === 'ms_tod').why, /Formula/);
  // mapped into its Our Header (Pending Duration / AD_Views had nothing mapped in)
  assert.deepEqual(config.headers.find((h) => h.id === 'b3').fromHeaders, ['ms_pend']);
  assert.deepEqual(config.headers.find((h) => h.id === 'b2').fromHeaders, ['my_views']);
  // formulas and a Tab's Total rule that named them
  assert.equal(config.headers.find((h) => h.id === 'ms_disp').formula, '[Meesho_All Orders]-[Meesho_Cancelled]');
  assert.equal(config.tabs[0].totals.b0.formula, 'SUM([Meesho_Cancelled])');
  // nothing left to do → the same object back; worked out again from the start, the same ids
  assert.equal(withMarketplaceHeaderLinks(config), config);
  assert.equal(withMarketplaceHeaderLinks(realistic()).headers.find((h) => h.name === 'ORDERS_Order ID').id, made.id);

  // Amazon added → its "&AMA" headers follow on the next edit
  const withAmazon = withMarketplaceHeaderLinks({ ...config, marketplaces: [...config.marketplaces, { id: 'am', name: 'Amazon' }] });
  assert.equal(withAmazon.headers.find((h) => h.id === 'ama_can').name, 'Amazon_Cancelled');
});

test('a header the admin unmaps is not mapped back by its name', () => {
  const linked = withMarketplaceHeaderLinks(realistic());
  const unmapped = withMarketplaceHeaderLinks(withHeaderUpdate(linked, 'b0', { fromHeaders: ['fl_can'] })); // × on Meesho_Cancelled
  const h = unmapped.headers.find((x) => x.id === 'ms_can');
  assert.equal(linkOf(h), null);
  assert.equal(h.marketplaceAuto, false);
  assert.deepEqual(unmapped.headers.find((x) => x.id === 'b0').fromHeaders, ['fl_can']);
  // later edits leave it alone; linking it by hand brings it back
  assert.equal(linkOf(withMarketplaceHeaderLinks({ ...unmapped, titleCards: [] }).headers.find((x) => x.id === 'ms_can')), null);
  const relinked = withMarketplaceHeaderLinks(withHeaderLinked(unmapped, 'ms_can', 'b0', 'me'));
  assert.ok(linkOf(relinked.headers.find((x) => x.id === 'ms_can')));
});

test('linking and renaming a template the size of the real one is quick', () => {
  const marketplaces = [{ id: 'me', name: 'Meesho', code: 'MS' }, { id: 'fl', name: 'Flipkart', code: 'FL' }, { id: 'my', name: 'Myntra', code: 'MYN' }, { id: 'am', name: 'Amazon', code: 'AMA' }];
  const headers = [ORDER, STATUS];
  for (let i = 0; i < 50; i += 1) {
    const subs = marketplaces.map((m) => ({ id: `s${i}${m.id}`, name: `&${m.code} Metric ${i}`, type: 'formula', formula: `[&${m.code} Metric ${Math.max(0, i - 1)}]+COUNT([Status], "X")` }));
    headers.push({ id: `b${i}`, name: `Metric ${i}`, type: 'number', fromHeaders: subs.map((s) => s.id) }, ...subs);
  }
  for (let i = 0; i < 500; i += 1) headers.push({ id: `raw${i}`, name: `FL_ORDERS_Column ${i}`, type: 'number' });
  const config = { headers, titleCards: [], tabs: [], overviewTabs: [], marketplaces };
  const t0 = performance.now();
  const out = withMarketplaceHeaderLinks(config);
  const ms = performance.now() - t0;
  assert.equal(out.headers.filter(linkOf).length, 700); // the 200 + the 500 sheet columns, under 500 new Our Headers
  assert.equal(out.headers.length, headers.length + 500);
  assert.equal(out.headers.find((h) => h.id === 's7me').formula, '[Meesho_Metric 6]+COUNT([Status], "X")');
  assert.ok(ms < 2000, `took ${ms.toFixed(0)}ms`);
  // renaming a marketplace renames its 50 at once
  const t1 = performance.now();
  const renamed = withMarketplaceHeaderLinks(withMarketplaceRenamed(out, 'me', 'Meesho India'));
  assert.equal(renamed.headers.find((h) => h.id === 's7me').formula, '[Meesho India_Metric 6]+COUNT([Status], "X")');
  assert.ok(performance.now() - t1 < 1000);
});

test('a header named exactly like an Our Header gets its place before one only mapped into it', () => {
  // "MYN_Seller_Orders_Reportseller sku code" was mapped into "SKU ID" by hand, and comes first
  const config = withMarketplaceHeaderLinks({
    headers: [
      { id: 'b_sku', name: 'SKU ID', type: 'alphanumeric', fromHeaders: ['raw_sku'] },
      { id: 'raw_sku', name: 'MYN_Seller_Orders_Reportseller sku code', type: 'alphanumeric' },
      { id: 'my_sku', name: '&MYN SKU ID', type: 'alphanumeric' },
    ],
    titleCards: [],
    marketplaces: [{ id: 'my', name: 'Myntra' }],
  });
  const name = (id) => config.headers.find((h) => h.id === id).name;
  assert.equal(name('my_sku'), 'Myntra_SKU ID');
  assert.equal(name('raw_sku'), 'Myntra_Seller_Orders_Reportseller sku code'); // under its own new Our Header
  assert.ok(config.headers.some((h) => h.name === 'Seller_Orders_Reportseller sku code' && !linkOf(h)));
});

test('adding a header: marketplaces first, then the name — the Our Header and a sub header per marketplace', () => {
  const form = (name, type = 'number') => ({ id: `new_${name}`, name, type, formula: type === 'formula' ? '1' : '', format: 'int' });
  const added = withOurHeaderAdded(base(), form('Lost'), ['mp_me', 'mp_am']);
  assert.equal(added.problem, undefined);
  assert.deepEqual(added.subs, ['Meesho_Lost', 'Amazon_Lost']);
  assert.equal(linkOf(byName(added.config, 'Lost')), null);
  assert.deepEqual(linkOf(byName(added.config, 'Amazon_Lost')), { marketplaceId: 'mp_am', headerId: 'new_Lost' });
  // an Our Header already there: only the sub headers it doesn't have yet
  const more = withOurHeaderAdded(added.config, form('Lost'), ['mp_me', 'mp_am']);
  assert.match(more.problem, /already has a sub header for every marketplace/);
  const cancelled = withOurHeaderAdded(base(), form('Cancelled'), ['mp_me']);
  assert.equal(cancelled.existed, true);
  assert.deepEqual(cancelled.subs, ['Meesho_Cancelled']);
  // "MS_Returns" is Meesho's "Returns" — the prefix picks the marketplace
  const prefixed = withOurHeaderAdded(base(), form('MS_Returns'), []);
  assert.deepEqual(prefixed.subs, ['Meesho_Returns']);
  assert.ok(byName(prefixed.config, 'Returns'));
  // a Formula Our Header works itself out — no sub headers
  const formula = withOurHeaderAdded(base(), form('Margin', 'formula'), ['mp_me']);
  assert.deepEqual(formula.subs, []);
  assert.ok(byName(formula.config, 'Margin'));
});

test('the dashboard ⓘ: a Formula header shows its formula; a common header the open marketplace’s own one, named', () => {
  let config = withMarketplaceHeaderAdded(base(), CANCELLED.id, MEESHO.id, { formula: 'COUNT([Status], "Cancelled")' }).config;
  config = withMarketplaceHeaderAdded(config, CANCELLED.id, AMAZON.id, { formula: '=COUNT([Status], "Canceled")' }).config;
  const { marketplaces: _m, ...global } = config;
  const meesho = byName(effectiveConfig(global, { marketplace: { name: 'Meesho' }, fileSlots: [] }, null, MEESHO.id), 'Cancelled');
  assert.equal(meesho.infoFormula, 'COUNT([Status], "Cancelled")');
  assert.match(meesho.infoFormulaFrom, /^Meesho/);
  const amazon = byName(effectiveConfig(global, { marketplace: { name: 'Amazon' }, fileSlots: [] }, null, AMAZON.id), 'Cancelled');
  assert.equal(amazon.infoFormula, 'COUNT([Status], "Canceled")'); // its own marketplace's, without the "="
  const sub = byName(effectiveConfig(global, { marketplace: { name: 'Meesho' }, fileSlots: [] }, null, MEESHO.id), meesho.infoFormulaFrom);
  assert.equal(sub.infoFormula, 'COUNT([Status], "Cancelled")'); // a Formula header: its own
  assert.equal(sub.infoFormulaFrom, '');
});
