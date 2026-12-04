import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeEmptyGlobalConfig, makeHeader, makeOverviewTab, makeTab, makeTitleCard, validateGlobalConfig } from '../data/templateSchema.js';
import { evaluateFormulaTyped } from '../lib/profitLoss/formula.js';
import { resolveTemplate } from '../lib/profitLoss/resolveTemplate.js';
import { effectiveConfig } from '../lib/profitLoss/effectiveConfig.js';
import { linkedHeadersOf, withMarketplaceHeaderLinks, withOurHeaderAdded } from '../lib/profitLoss/marketplaceHeaderLinks.js';
import { withPaymentTemplates } from '../lib/profitLoss/paymentTemplates.js';
import { marketplaceConfigOf, withMarketplaceConfig } from '../lib/profitLoss/versionMarketplaces.js';
import { marketplaceColumns, withAddedMappings } from '../lib/profitLoss/marketplaceHeaders.js';
import { planPnlReview, withNeeds, withPnlCardCleanup, withPnlChanges, withPnlCleanup, withPnlColumnOff, withoutDeadLinks } from '../lib/profitLoss/pnlReview.js';

// Template Settings › Header › P&L Check (lib/profitLoss/pnlReview.js).

const seed = JSON.parse(readFileSync(new URL('../data/paymentTemplates.json', import.meta.url), 'utf8'));

// A Global Settings config like the admins' own: the three marketplaces with
// their files (from the payment templates), Our Headers with a sub header per
// marketplace, and the old formulas on Meesho's.
const NUMBER_BASES = [
  'All Orders', 'Cancelled', 'Dispatch Order', 'RTO', 'Delivered', 'Customer Return', 'Exchange', 'Lost', 'Net Order',
  'Dispatch Amount', 'Return Amount', 'Net Sales', 'Order Wise Settlement', 'Shipping Cost', 'Forward Shipping Cost', 'Return Shipping Cost',
  'MP Fees Order Wise', 'Total MP Fees', 'TCS In', 'TDS In', 'Claim Amount', 'Compensation', 'Marketplace GST In', 'Selling GST Out', 'Tax Ledger',
  'P&L Before EXP', 'P&L Before Tax', 'P&L', 'Final P&L', 'Qty', 'Commission Fees', 'Waivers',
  'Dispatch to Cust Return %', 'Delivered Cust Return %', 'Dispatch Contribution %', 'FP&L Per Order (Dispatched)', 'Profit Contribution %', 'Claim P&L',
];
function fixture() {
  let config = { ...makeEmptyGlobalConfig(), marketplaces: withPaymentTemplates({ marketplaces: [] }, seed).config.marketplaces.filter((m) => m.name !== 'Amazon') };
  const ids = config.marketplaces.map((m) => m.id);
  const add = (name, type = 'number', extra = {}) => {
    config = withOurHeaderAdded(config, { ...makeHeader({ name, type, source: 'manual' }), ...extra }, type === 'formula' ? [] : ids).config;
  };
  add('Status', 'text', { format: 'text' });
  add('SKU ID', 'alphanumeric', { format: 'text' });
  add('Order Date', 'date', { format: 'text' });
  add('Settlement Date', 'date', { format: 'text' });
  add('Claims Reason', 'text', { format: 'text' });
  for (const n of NUMBER_BASES) add(n);
  config = withOurHeaderAdded(config, { ...makeHeader({ name: 'Product GST %', type: 'number', source: 'manual' }), format: 'pct' }, []).config;
  config = withOurHeaderAdded(config, { ...makeHeader({ name: 'Dispatch To RTO %', type: 'formula', source: 'manual' }), formula: '=[Meesho_RTO]*100/[Meesho_Dispatch Order]' }, []).config;
  // Meesho's formulas as the admins wrote them
  const meesho = config.marketplaces.find((m) => m.name === 'Meesho');
  const sub = (base) => config.headers.find((h) => h.name === `Meesho_${base}`);
  const formula = { Cancelled: 'COUNT([Meesho_Status], "Cancelled")', RTO: 'COUNT([Meesho_Status], "RTO")', 'Net Sales': '[Meesho_Dispatch Amount]-[Meesho_Return Amount]' };
  config = { ...config, headers: config.headers.map((h) => (Object.entries(formula).some(([b]) => sub(b)?.id === h.id) ? { ...h, type: 'formula', formula: formula[h.name.replace('Meesho_', '')] } : h)) };
  // Meesho's columns mapped as in the admins' live setup
  const live = [
    ['Sub Order No', 'Order-Id'], ['Live Order Status', 'Meesho_Status'], ['Product GST %', 'Product GST %'],
    ['Total Sale Amount (Incl. Shipping & GST)', 'Meesho_Dispatch Amount'], ['Total Sale Return Amount (Incl. Shipping & GST)', 'Meesho_Return Amount'],
  ];
  for (const [column, header] of live) {
    const id = config.headers.find((h) => h.name === header).id;
    const cols = marketplaceColumns(marketplaceConfigOf(meesho)).filter((c) => c.name === column);
    config = withMarketplaceConfig(config, meesho.id, (mc) => withAddedMappings(mc, id, cols));
  }
  // a test header named "1", an empty one, one with dead links
  config = withOurHeaderAdded(config, makeHeader({ name: '1', type: 'number', source: 'manual' }), [meesho.id]).config;
  config = withOurHeaderAdded(config, makeHeader({ name: 'Satyam', type: 'number', source: 'manual' }), ids).config;
  config = { ...config, headers: config.headers.map((h) => (h.name === 'Shipping Cost' ? { ...h, fromHeaders: [...(h.fromHeaders || []), 'hdr_gone'] } : h)) };
  // Title Cards as the admins had them — empty formulas, one misspelt, one that
  // shows a header nothing fills — and the two P&L Overviews with their bands
  const card = (name, format = 'money') => ({ ...makeTitleCard(name), mainValue: { type: 'formula', formula: '', format }, subValue: { type: 'formula', formula: '', format: 'int' } });
  const cards = ['Final P&L', 'Tax ladger', 'Dispatch To RTO %', 'RTO', 'Other MP Fees'].map((n) => card(n));
  config = {
    ...config,
    titleCards: cards,
    overviewTabs: [
      { ...makeOverviewTab('Quick P&L'), hierarchyHeaderIds: ['hdr_order_id'], fixedHeaderId: 'hdr_order_id', titleCardIds: [cards[4].id, cards[1].id, cards[0].id] },
      { ...makeOverviewTab('Quick Order Analysis'), hierarchyHeaderIds: ['hdr_order_id'], fixedHeaderId: 'hdr_order_id', titleCardIds: [cards[3].id, cards[2].id] },
    ],
  };
  return withMarketplaceHeaderLinks(config);
}

const items = (plan) => [...plan.items.values()];

test('a header named "1" no longer turns every 1 in a formula into a blank', () => {
  const rows = (name) => ({ Status: ['Cancelled', 'Delivered'] }[name] ?? null);
  const run = (f, names) => evaluateFormulaTyped(f, { 1: 7 }, names, rows).value;
  assert.equal(run('5 - 1', ['Status', '1']), 4);
  assert.equal(run('COUNT([Status], "Cancelled") * 10', ['Status', '1']), 10); // the COUNT came to 1
  assert.equal(run('IF(COUNT([Status], "Cancelled") > 0, 3, 1/0)', ['Status', '1']), 3);
  assert.equal(run('[1] + 2', ['Status', '1']), 9); // in brackets it is still the header
});

test('P&L Check lists what is different, applies nothing unless ticked, and leaves nothing behind', () => {
  const config = fixture();
  const plan = planPnlReview(config);
  const keys = plan.batches.map((b) => b.key);
  for (const k of ['new', 'meesho-columns', 'meesho-counts', 'meesho-money', 'flipkart-columns', 'flipkart-counts', 'flipkart-money', 'myntra-columns', 'myntra-counts', 'myntra-money', 'shared']) {
    assert.ok(keys.includes(k), `batch ${k}`);
  }
  assert.ok(!JSON.stringify(plan.batches).includes('Amazon'), 'Amazon is left out');
  assert.equal(withPnlChanges(config, []), config); // nothing ticked → nothing changes

  const all = withMarketplaceHeaderLinks(withPnlChanges(config, items(plan).map((i) => i.id)));
  assert.deepEqual(validateGlobalConfig(all).errors, []);
  const again = planPnlReview(all);
  assert.deepEqual(items(again).filter((i) => ['new', 'mapping', 'formula', 'shared'].includes(i.kind)).map((i) => i.id), []);
});

test('ticking a step ticks what it needs: its new header and the columns it reads', () => {
  const plan = planPnlReview(fixture());
  const picked = withNeeds(plan, ['f:meesho:P&L Before EXP']);
  assert.ok(picked.has('new:Sold Product Cost'));
  assert.ok(picked.has('map:meesho:@Order Wise Settlement'));
  const rto = withNeeds(plan, ['f:flipkart:RTO']);
  assert.ok(rto.has('new:Return Type') && rto.has('map:flipkart:@Return Type'));
  // and applying just that one is a valid config
  const one = withMarketplaceHeaderLinks(withPnlChanges(fixture(), ['f:meesho:P&L Before EXP']));
  assert.deepEqual(validateGlobalConfig(one).errors, []);
  assert.equal(one.headers.find((h) => h.name === 'Meesho_P&L Before EXP').formula, 'IF(COUNT([Meesho_Order Wise Settlement]) > 0, SUM([Meesho_Order Wise Settlement])-[Meesho_Sold Product Cost], 1/0)');
});

test('the suggestions say what each marketplace’s files say', () => {
  const plan = planPnlReview(fixture());
  const next = (id) => plan.items.get(id)?.next;
  assert.match(next('f:meesho:RTO'), /"rto\*"/); // RTO and RTO_COMPLETE
  assert.match(next('f:meesho:Exchange'), /"\*exchange\*"/); // DOOR_STEP_EXCHANGED
  assert.match(next('f:meesho:Net Sales'), /SUM\(\[Meesho_Dispatch Amount\]\)\+SUM\(\[Meesho_Return Amount\]\)/);
  assert.match(next('f:myntra:Cancelled'), /COUNTUNIQUE\(\[Order-Id\], \[Myntra_Status\], "F"\)/); // F = cancelled, C = delivered — each order once
  assert.match(next('f:flipkart:RTO'), /"Logistics Return"/);
  assert.match(next('map:meesho:@Status'), /Order File › Sheet1 › Reason for Credit Entry/);
  assert.match(next('map:flipkart:Order-Id'), /order_item_id/);
  assert.equal(next('shared:Dispatch To RTO %'), '([RTO]*100)/[Dispatch Order]');
});

test('worked out on Meesho rows: returns come off the sales, stock that came back costs nothing', () => {
  const config = fixture();
  const all = withMarketplaceHeaderLinks(withPnlChanges(config, items(planPnlReview(config)).map((i) => i.id)));
  const mp = all.marketplaces.find((m) => m.name === 'Meesho');
  const eff = effectiveConfig(all, marketplaceConfigOf(mp), null, mp.id);
  const row = (id, status, sale, ret, settle, cost) => ({
    orderId: id, sku: 'S1', company: 'Meesho_Test', skuCost: { cogs: cost, otherExpense: 10, costGst: 5 },
    // a Payment File row: paid, so it has its payout's Transaction ID (P&L
    // Check maps it into Transaction-Id — costs are then of paid orders only)
    meta: { 'Sub Order No': id, 'Transaction ID': `T-${id}`, 'Supplier SKU': 'S1', 'Live Order Status': status, 'Total Sale Amount (Incl. Shipping & GST)': sale, 'Total Sale Return Amount (Incl. Shipping & GST)': ret, 'Final Settlement Amount': settle, 'Product GST %': 5 },
  });
  const rows = [
    row('a1', 'Delivered', 400, 0, 300, 100),
    row('a2', 'Return', 400, -400, -50, 100),
    row('a3', 'RTO', 400, -400, -60, 100),
    { orderId: 'a4', sku: 'S1', company: 'Meesho_Test', skuCost: { cogs: 100, otherExpense: 10, costGst: 5 }, meta: { 'Sub Order No': 'a4', SKU: 'S1', 'Reason for Credit Entry': 'CANCELLED' } },
  ];
  const a = resolveTemplate(eff, { canonicalRows: rows }).aggregate;
  assert.equal(a['All Orders'], 4);
  assert.equal(a.Cancelled, 1); // only in the Order File
  assert.equal(a.RTO, 1);
  assert.equal(a['Customer Return'], 1);
  assert.equal(a['Net Sales'], 400); // 1200 sold − 800 returned
  assert.equal(a['Order Wise Settlement'], 190);
  assert.equal(a['Sold Product Cost'], 100); // only the delivered one
  assert.equal(a['Dispatched Office Expense'], 30); // the cancelled order was never packed
  assert.equal(a['P&L Before EXP'], 90); // 190 − 100
  assert.equal(a['P&L Before Tax'], 60); // − 30
});

test('Clean Up lists what does nothing — never what a suggestion fills — and deletes only when pressed', () => {
  const config = fixture();
  const plan = planPnlReview(config);
  const names = plan.cleanup.remove.map((x) => x.name);
  assert.ok(names.includes('Satyam'));
  assert.ok(names.includes('1'));
  for (const filled of ['Commission Fees', 'Waivers', 'Total MP Fees', 'Exchange']) assert.ok(!names.includes(filled), filled);
  const satyam = plan.cleanup.remove.find((x) => x.name === 'Satyam');
  const after = withPnlCleanup(config, satyam.id);
  assert.ok(!after.headers.some((h) => /Satyam/.test(h.name)));
  assert.equal(after.headers.length, config.headers.length - 1 - satyam.subs.length);
  // a dead link is dropped on its own button too
  const dead = plan.cleanup.deadLinks.find((d) => d.name === 'Shipping Cost');
  assert.equal(dead.count, 1);
  const fixed = withoutDeadLinks(config, dead.id);
  const ship = fixed.headers.find((h) => h.id === dead.id);
  assert.ok(!ship.fromHeaders.includes('hdr_gone'));
  assert.equal(ship.fromHeaders.length, linkedHeadersOf(fixed.headers, dead.id).size);
});

test('Amazon is never touched — not even an empty AMA_ header on the Clean Up list', () => {
  let config = fixture();
  for (const name of ['AMA_Pending Duration', '&AMA Dispatch To RTO %', 'Amazon Thing']) {
    config = withOurHeaderAdded(config, makeHeader({ name, type: 'number', source: 'manual' }), []).config;
  }
  const plan = planPnlReview(config);
  const listed = plan.cleanup.remove.map((x) => x.name);
  for (const n of ['AMA_Pending Duration', '&AMA Dispatch To RTO %', 'Amazon Thing']) assert.ok(!listed.includes(n), n);
  assert.ok(![...plan.items.values()].some((i) => /amazon|^ama/i.test(i.title)), 'no suggestion for Amazon');
});

test('Title Cards: formulas for the ones you have, the new ones in their band, in P&L order', () => {
  const config = fixture();
  const plan = planPnlReview(config);
  const item = (id) => plan.items.get(id);
  assert.equal(item('card:Tax Ledger').title, 'Tax ladger → Tax Ledger'); // misspelt name fixed
  assert.match(item('card:Dispatch To RTO %').next, /^\(\[RTO\]\*100\)\/\[Dispatch Order\] · pct/); // a % divides two totals
  assert.match(item('card:RTO').next, /^\[RTO\] · int/); // a count is a whole number, not money
  assert.ok(item('cardnew:Net Sales'));
  assert.ok(withNeeds(plan, ['card:Final P&L']).size >= 1);
  assert.ok(withNeeds(plan, ['tabCards:overviewTabs:Quick P&L']).has('cardnew:Net Sales')); // the order ticks the new cards it lists

  const all = withMarketplaceHeaderLinks(withPnlChanges(config, items(plan).map((i) => i.id)));
  assert.deepEqual(validateGlobalConfig(all).errors, []);
  const byId = new Map(all.titleCards.map((c) => [c.id, c]));
  const band = (n) => all.overviewTabs.find((o) => o.name === n).titleCardIds.map((id) => byId.get(id).name);
  assert.deepEqual(band('Quick P&L').slice(0, 3), ['Net Sales', 'Dispatch Amount', 'Return Amount']);
  assert.equal(band('Quick P&L').at(-1), 'Other MP Fees'); // a card of yours not in the list stays, after them
  assert.ok(band('Quick P&L').includes('Tax Ledger'));
  assert.deepEqual(band('Quick Order Analysis').slice(0, 3), ['All Orders', 'Cancelled', 'Dispatch Order']);
  assert.equal(all.titleCards.find((c) => c.name === 'Tax Ledger').mainValue.formula, '[Tax Ledger]');
  // nothing left to suggest
  assert.deepEqual(items(planPnlReview(all)).map((i) => i.id), []);
  // Clean Up lists the card that shows nothing, used in Quick P&L
  const other = planPnlReview(all).cleanup.cards.find((c) => c.name === 'Other MP Fees');
  assert.deepEqual(other.usedIn, ['shown in Quick P&L']);
  const gone = withPnlCardCleanup(all, other.id);
  assert.ok(!gone.titleCards.some((c) => c.name === 'Other MP Fees'));
  assert.ok(!gone.overviewTabs.some((o) => o.titleCardIds.includes(other.id)));
});

test('Title Card values on Meesho rows: % from totals, counts whole', () => {
  const config = fixture();
  const all = withMarketplaceHeaderLinks(withPnlChanges(config, items(planPnlReview(config)).map((i) => i.id)));
  const mp = all.marketplaces.find((m) => m.name === 'Meesho');
  const eff = effectiveConfig(all, marketplaceConfigOf(mp), null, mp.id);
  const row = (id, sku, status, sale, ret, settle) => ({
    orderId: id, sku, company: 'Meesho_Test', skuCost: { cogs: 100, otherExpense: 10, costGst: 5 },
    meta: { 'Sub Order No': id, 'Supplier SKU': sku, 'Live Order Status': status, 'Total Sale Amount (Incl. Shipping & GST)': sale, 'Total Sale Return Amount (Incl. Shipping & GST)': ret, 'Final Settlement Amount': settle, 'Product GST %': 5 },
  });
  // two SKUs: one 50% RTO, one 0% — the card must say 1 of 4 dispatched = 25%, not 50% + 0%
  const rows = [row('a', 'S1', 'RTO', 400, -400, -60), row('b', 'S1', 'Delivered', 400, 0, 300), row('c', 'S2', 'Delivered', 400, 0, 300), row('d', 'S2', 'Delivered', 400, 0, 300)];
  const out = resolveTemplate(eff, { canonicalRows: rows });
  const card = (n) => out.titleCardValues[all.titleCards.find((c) => c.name === n).id];
  assert.equal(card('Dispatch To RTO %').main.raw, 25);
  assert.equal(card('RTO').main.raw, 1);
  assert.equal(card('Net Sales').main.raw, 1200);
  assert.equal(card('Final P&L').main.raw > 0, true);
});

test('Overview Tabs: General Order Wise and SKU Wise with every Our Header; each marketplace’s Overview gets all its own headers', () => {
  let config = fixture();
  const meesho = config.marketplaces.find((m) => m.name === 'Meesho');
  config = { ...config, overviewTabs: [...config.overviewTabs, { ...makeOverviewTab('Meesho', 5), hierarchyHeaderIds: ['hdr_order_id'], fixedHeaderId: 'hdr_order_id', headerIds: [] }] };
  const plan = planPnlReview(config);
  assert.ok(plan.items.has('overview:General Order Wise') && plan.items.has('overview:General SKU Wise') && plan.items.has('tabCols:overviewTabs:Meesho'));
  const all = withMarketplaceHeaderLinks(withPnlChanges(config, items(plan).map((i) => i.id)));
  assert.deepEqual(validateGlobalConfig(all).errors, []);
  const byId = new Map(all.headers.map((h) => [h.id, h]));
  const ov = (n) => all.overviewTabs.find((o) => o.name === n);
  const names = (ids) => ids.map((id) => byId.get(id)?.name);
  assert.deepEqual(names(ov('General Order Wise').hierarchyHeaderIds), ['Order-Id', 'Transaction-Id']);
  assert.deepEqual(names(ov('General SKU Wise').hierarchyHeaderIds), ['SKU ID', 'Order-Id', 'Transaction-Id']);
  const cols = names(ov('General Order Wise').headerIds);
  assert.equal(cols[0], 'Account Name'); // P&L order: who / what first
  assert.ok(cols.includes('Sold Product Cost') && cols.includes('Final P&L')); // made in the same Apply
  assert.ok(!cols.includes('Satyam') && !cols.includes('1')); // Clean Up's list stays out
  assert.ok(!cols.includes('Order-Id')); // a level is not a column too
  assert.ok(!cols.some((n) => /_/.test(n) && n.startsWith('Meesho')), 'no marketplace header in a general Overview');
  const mCols = names(ov('Meesho').headerIds);
  const ourNames = new Set(all.headers.filter((h) => !h.name.includes('_')).map((h) => h.name));
  assert.ok(mCols.length && mCols.every((n) => n.startsWith('Meesho_') || ourNames.has(n))); // its own, and the P&L's Our Headers
  assert.ok(mCols.includes('Net Sales') && mCols.includes('Final P&L'));
  assert.ok(mCols.includes('Meesho_Final P&L') && mCols.includes('Meesho_Sold Product Cost'));
  assert.ok(!mCols.includes('Meesho_Satyam'));
  assert.equal(all.overviewTabs.filter((o) => o.name === 'General SKU Wise').length, 1);
  assert.deepEqual(items(planPnlReview(all)).map((i) => i.id), []); // nothing left
  // the marketplace's own Overview only got its own: no other marketplace's
  assert.ok(!mCols.some((n) => n.startsWith('Flipkart_')));
  assert.ok(meesho);
});

test('SUM / COUNT with several conditions, "=" blank, "<>" has a value, "<>A" not A, COUNTUNIQUE once per order', () => {
  const rows = [
    { O: 'a', P: 100, D: 300, T: 'X', S: 'Delivered' }, { O: 'a', P: 100, D: 0, T: 'X2', S: '' },
    { O: 'b', P: 100, D: 250, T: 'X', S: 'Return' }, { O: 'c', P: 100, D: '', T: '', S: 'DELIVERED' }, { O: 'd', P: 50, D: '', T: null, S: 'CANCELLED' },
  ];
  const names = ['O', 'P', 'D', 'T', 'S'];
  const run = (f) => evaluateFormulaTyped(f, {}, names, rows).value;
  assert.equal(run('COUNT([O])'), 5);
  assert.equal(run('COUNTUNIQUE([O])'), 4); // a on 2 rows counts once
  assert.equal(run('SUM([P], [T], "=")'), 150);
  assert.equal(run('SUM([P], [T], "<>")'), 300);
  assert.equal(run('SUM([P], [T], "=", [S], "Delivered")'), 100); // both must hold — DELIVERED is Delivered
  assert.equal(run('SUM([P], [D], "<>0")'), 200); // the sale rows only
  assert.equal(run('COUNTUNIQUE([O], [S], "Delivered", "Return")'), 3);
  assert.equal(run('SUM([P], [S], "Delivered", [T], "X", [D], "300")'), 100);
});

test('on Meesho rows: each order once, cost once on its sale row and only when paid, unpaid in Unsettled, Bank Settlement after ads, GST % averaged', () => {
  let config = fixture();
  const ids = config.marketplaces.map((m) => m.id);
  for (const name of ['Listing Price', 'Unsettled Amount', 'Bank Settlement']) {
    config = withOurHeaderAdded(config, { ...makeHeader({ name, type: 'number', source: 'manual' }), format: 'money' }, ids).config;
  }
  const meesho = config.marketplaces.find((m) => m.name === 'Meesho');
  const txn = config.headers.find((h) => h.name === 'Transaction-Id');
  const txnCols = marketplaceColumns(marketplaceConfigOf(meesho)).filter((c) => c.name === 'Transaction ID');
  config = withMarketplaceHeaderLinks(withMarketplaceConfig(config, meesho.id, (mc) => withAddedMappings(mc, txn.id, txnCols)));
  const plan = planPnlReview(config);
  assert.ok(plan.marketplaces.meesho.paid && !plan.marketplaces.myntra.paid); // Meesho's files say which orders are paid
  const all = withMarketplaceHeaderLinks(withPnlChanges(config, items(plan).map((i) => i.id)));
  assert.deepEqual(validateGlobalConfig(all).errors, []);
  const mp = all.marketplaces.find((m) => m.name === 'Meesho');
  const eff = effectiveConfig(all, marketplaceConfigOf(mp), null, mp.id);
  const cost = { cogs: 100, otherExpense: 10, costGst: 5 };
  const pay = (id, status, sale, ret, settle, t = 'T1') => ({
    orderId: id, sku: 'S1', company: 'Meesho_Test', skuCost: cost,
    meta: { 'Sub Order No': id, 'Supplier SKU': 'S1', 'Live Order Status': status, 'Total Sale Amount (Incl. Shipping & GST)': sale, 'Total Sale Return Amount (Incl. Shipping & GST)': ret, 'Final Settlement Amount': settle, 'Transaction ID': t, 'Product GST %': 5 },
  });
  const unpaid = (id, status, price) => ({ orderId: id, sku: 'S1', company: 'Meesho_Test', skuCost: cost, meta: { 'Sub Order No': id, SKU: 'S1', 'Reason for Credit Entry': status, 'Supplier Discounted Price (Incl GST and Commision)': price } });
  const rows = [
    pay('a1', 'Delivered', 400, 0, 300),
    pay('a1', '', 0, 0, -20, 'T2'), // a later adjustment of a1 — no sale, no status
    pay('a2', 'Return', 400, -400, -50),
    unpaid('a3', 'DELIVERED', 289), // delivered, not paid yet
    unpaid('a4', 'CANCELLED', 289),
  ];
  const out = resolveTemplate(eff, { canonicalRows: rows });
  const a = out.aggregate;
  assert.equal(a['All Orders'], 4); // a1 is on 2 rows — one order
  assert.equal(a.Cancelled, 1);
  assert.equal(a['Customer Return'], 1);
  assert.equal(a['Unsettled Order'], 1);
  assert.equal(a['Unsettled Amount'], 289);
  assert.equal(a['Order Wise Settlement'], 230);
  assert.equal(a['Sold Product Cost'], 100); // a1 once — not its adjustment row, not the unpaid a3
  assert.equal(a['Dispatched Office Expense'], 20); // a1 and a2
  assert.equal(a['P&L Before EXP'], 130);
  assert.equal(a['Bank Settlement'], 230); // no ads here
  const gst = eff.headers.find((h) => h.name === 'Product GST %');
  assert.equal(out.tableRows[0].cells[gst.id].raw, 5); // 5% on every row — not 15%
});

test('Tabs: each P&L tab gets its headers, Title Cards and Total row; a marketplace column in a shared tab is listed to take off', () => {
  let config = fixture();
  const id = (n) => config.headers.find((h) => h.name === n)?.id;
  config = {
    ...config,
    tabs: [{ ...makeTab('Upload File & Cost Sheet'), headerIds: [id('SKU ID')] }],
    overviewTabs: [
      ...config.overviewTabs.map((o) => (o.name === 'Quick P&L' ? { ...o, headerIds: [id('Meesho_Final P&L'), id('Dispatch Order')], totals: { [id('Dispatch Order')]: { mode: 'avg' } } } : o)),
      { ...makeOverviewTab('Banking', 3), hierarchyHeaderIds: [id('Transaction-Id'), id('Order-Id')], fixedHeaderId: id('Transaction-Id'), headerIds: [] },
    ],
  };
  const plan = planPnlReview(config);
  assert.ok(plan.items.has('tabCols:overviewTabs:Banking') && plan.items.has('tabCards:overviewTabs:Banking'));
  assert.ok(!plan.items.has('overview:Status Wise')); // not made: the files write a status in different ways
  const all = withMarketplaceHeaderLinks(withPnlChanges(config, items(plan).map((i) => i.id)));
  assert.deepEqual(validateGlobalConfig(all).errors, []);
  const byId = new Map(all.headers.map((h) => [h.id, h]));
  const ov = (n) => all.overviewTabs.find((o) => o.name === n);
  const names = (list) => list.map((x) => byId.get(x)?.name);
  const bank = names(ov('Banking').headerIds);
  for (const n of ['Order Wise Settlement', 'MP Fees Order Wise', 'TCS In', 'TDS In']) assert.ok(bank.includes(n), n);
  const quick = ov('Quick P&L');
  const qCols = names(quick.headerIds);
  assert.equal(qCols[0], 'Meesho_Final P&L'); // yours stay where they are
  assert.ok(qCols.indexOf('Net Sales') < qCols.indexOf('Final P&L')); // new ones in P&L order
  const fpl = all.headers.find((h) => h.name === 'FP&L Per Order (Dispatched)');
  assert.deepEqual(quick.totals[fpl.id], { mode: 'formula', formula: '[Final P&L]/[Dispatch Order]' }); // a ratio of the totals
  assert.equal(quick.totals[all.headers.find((h) => h.name === 'Profit Contribution %').id].mode, 'sum');
  const cards = new Map(all.titleCards.map((c) => [c.id, c.name]));
  assert.deepEqual(quick.titleCardIds.map((x) => cards.get(x)).slice(0, 2), ['Net Sales', 'Dispatch Amount']);
  assert.deepEqual(items(planPnlReview(all)).map((i) => i.id), []); // nothing left
  // Clean Up lists the Meesho column in Quick P&L; taking it off leaves the header
  const col = planPnlReview(all).cleanup.columns.find((c) => c.name === 'Meesho_Final P&L');
  assert.equal(col.tabName, 'Quick P&L');
  const off = withPnlColumnOff(all, col.key, col.tabId, col.id);
  assert.ok(!off.overviewTabs.find((o) => o.id === col.tabId).headerIds.includes(col.id));
  assert.ok(off.headers.some((h) => h.id === col.id));
});

// ── Sum / Avg, Flipkart's Net Sales, a SKU on two marketplaces ──────────────

const applied = () => {
  const config = fixture(); // one fixture: Sum / Avg suggestions are per header id
  return withMarketplaceHeaderLinks(withPnlChanges(config, items(planPnlReview(config)).map((i) => i.id)));
};
// A marketplace's sheet column by its plain name — the name a row's meta has.
const columnNamed = (config, mpName, label) => {
  const mp = config.marketplaces.find((m) => m.name === mpName);
  const plain = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return marketplaceColumns(marketplaceConfigOf(mp)).find((c) => plain(c.name.split(/\r?\n|=/)[0]) === plain(label)).name;
};
const flipkartRow = (config, id, values) => ({
  orderId: id, sku: 'S1', company: 'Flipkart_Test', skuCost: { cogs: 100, otherExpense: 10, costGst: 5 },
  meta: Object.fromEntries(Object.entries({ 'Order item ID': id, 'NEFT ID': `N-${id}`, 'Seller SKU': 'S1', ...values }).map(([k, v]) => [columnNamed(config, 'Flipkart', k), v])),
});
// Row 4 of the July sample: ₹264 sale, ₹51 offer Flipkart pays, −₹31.62 your share of it.
const SAMPLE = {
  'Bank Settlement Value (Rs.)': 279.401, 'Sale Amount (Rs.)': 264, 'Total Offer Amount (Rs.)': 51, 'My share (Rs.)': -31.62,
  'Marketplace Fee (Rs.)': -2, 'TCS (Rs.)': -1.349, 'TDS (Rs.)': -0.27, 'GST on MP Fees (Rs.)': -0.36, 'Protection Fund (Rs.)': 0, 'Refund (Rs.)': 0,
};

test('Sum / Avg: every main header gets one — counts and amounts Sum, % and per-order values Avg', () => {
  const plan = planPnlReview(fixture());
  const item = (name) => items(plan).find((i) => i.kind === 'combine' && i.title === name);
  assert.equal(item('All Orders').next, 'Sum');
  assert.equal(item('Net Sales').next, 'Sum');
  assert.equal(item('Final P&L').next, 'Sum');
  assert.equal(item('Delivered Cust Return %').next, 'Avg');
  assert.equal(item('FP&L Per Order (Dispatched)').next, 'Avg'); // a money format, but per order
  assert.match(item('FP&L Per Order (Dispatched)').current, /not set \(Sum by default\)/);
  assert.ok(!items(plan).some((i) => i.kind === 'combine' && /^Meesho_|^Flipkart_|^Myntra_/.test(i.title)), 'never on a marketplace’s own header');
  assert.ok(!items(plan).some((i) => i.kind === 'combine' && ['Satyam', '1'].includes(i.title)), 'never on one Clean Up lists');

  const all = applied();
  const our = (name) => all.headers.find((h) => h.name === name);
  assert.equal(our('All Orders').combine, 'sum');
  assert.equal(our('Profit Contribution %').combine, 'avg');
  assert.equal(our('Sold Product Cost').combine, 'sum'); // made here — with its Sum already
  assert.deepEqual(items(planPnlReview(all)).filter((i) => i.kind === 'combine').map((i) => i.title), []);
});

test('Flipkart Net Sales holds the offer Flipkart pays and your share of it; Meesho’s fees leave Recovery out', () => {
  const plan = planPnlReview(fixture());
  assert.equal(plan.items.get('f:flipkart:Net Sales').next, 'IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_Order Wise Settlement])-SUM([Flipkart_Total MP Fees])-SUM([Flipkart_TCS In])-SUM([Flipkart_TDS In])-SUM([Flipkart_Marketplace GST In])-SUM([Flipkart_Claim Amount]), 1/0)');
  assert.doesNotMatch(plan.items.get('f:meesho:MP Fees Order Wise').next, /Recovery/); // no Recovery header in this setup
  const withRecovery = withOurHeaderAdded(fixture(), makeHeader({ name: 'Recovery', type: 'number', source: 'manual' }), fixture().marketplaces.map((m) => m.id)).config;
  assert.match(planPnlReview(withRecovery).items.get('f:meesho:MP Fees Order Wise').next, /-SUM\(\[Meesho_Recovery\]\)/);

  const all = applied();
  const mp = all.marketplaces.find((m) => m.name === 'Flipkart');
  const eff = effectiveConfig(all, marketplaceConfigOf(mp), null, mp.id);
  const a = resolveTemplate(eff, { canonicalRows: [flipkartRow(all, 'OI1', SAMPLE)] }).aggregate;
  assert.equal(a['Dispatch Amount'], 264);
  assert.equal(a['Net Sales'], 283.38); // 264 + 51 − 31.62 — the settlement before fees, taxes and claims
  assert.equal(a['Order Wise Settlement'], 279.401);
});

test('a SKU sold on Meesho and Flipkart: one row, each marketplace on its own orders, then added up', () => {
  const all = applied();
  const ms = all.marketplaces.find((m) => m.name === 'Meesho');
  // Both marketplaces' file mappings, so each one's rows can be read.
  const fl = all.marketplaces.find((m) => m.name === 'Flipkart');
  const both = { ...marketplaceConfigOf(ms), fileSlots: [...marketplaceConfigOf(ms).fileSlots, ...marketplaceConfigOf(fl).fileSlots] };
  const eff = effectiveConfig(all, both, null, ms.id);
  const meesho = {
    orderId: 'a1', sku: 'S1', company: 'Meesho_Test', skuCost: { cogs: 100, otherExpense: 10, costGst: 5 },
    meta: { 'Sub Order No': 'a1', 'Transaction ID': 'T-a1', 'Supplier SKU': 'S1', 'Live Order Status': 'Delivered', 'Total Sale Amount (Incl. Shipping & GST)': 400, 'Total Sale Return Amount (Incl. Shipping & GST)': 0, 'Final Settlement Amount': 300, 'Product GST %': 5 },
  };
  const out = resolveTemplate(eff, { canonicalRows: [meesho, flipkartRow(all, 'OI1', SAMPLE)] });
  assert.equal(out.tableRows.length, 1); // one SKU, one row
  const [row] = out.tableRows;
  const v = (name) => row.cells[all.headers.find((h) => h.name === name).id].raw;
  assert.equal(v('Meesho_All Orders'), 1);
  assert.equal(v('Flipkart_All Orders'), 1);
  assert.equal(v('All Orders'), 2); // Sum
  assert.equal(v('Meesho_Net Sales'), 400);
  assert.equal(v('Flipkart_Net Sales'), 283.38);
  assert.equal(v('Net Sales'), 683.38); // Sum
  assert.equal(v('Order Wise Settlement'), 579.401);
});
