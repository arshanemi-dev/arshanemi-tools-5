import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHeader, RESERVED_HEADER_IDS, validateGlobalConfig } from '../data/templateSchema.js';
import { NEFT_CARD, SITE_AMOUNT, SITE_ID, SITE_TAB, SITE_TYPE, siteColumns, siteIdAmountPlan, withSiteIdAmount } from '../lib/profitLoss/siteIdAmount.js';
import { linkOf, withMarketplaceHeaderLinks } from '../lib/profitLoss/marketplaceHeaderLinks.js';
import { readHeaderFromRow } from '../lib/profitLoss/resolveTemplate.js';
import { sheetLabelOf } from '../lib/profitLoss/sheetLabel.js';
import { cardTabTarget, linkableTabs } from '../lib/profitLoss/titleCardLinks.js';

// Flipkart's Settled Transaction Report: one Site Id (the line's own id), one
// Site Type ([sheet]-[its id column]) and one Site Amount (its Settlement
// Value) mapped on every sheet.

const SLOT = 'slot_settled';
const sheet = (name, headers, include = true) => ({ name, headers, include });
const config = () => ({
  headers: [
    { ...makeHeader({ name: 'Order-Id', type: 'text' }), id: RESERVED_HEADER_IDS.orderId, reserved: true },
    { ...makeHeader({ name: 'Transaction-Id', type: 'text' }), id: RESERVED_HEADER_IDS.transactionId, reserved: true },
  ],
  tabs: [], titleCards: [], graphs: [], overviewTabs: [],
  marketplaces: [
    { id: 'mp_ms', name: 'Meesho', marketplace: { name: 'Meesho' }, fileSlots: [] },
    {
      id: 'mp_fk',
      name: 'Flipkart',
      marketplace: { name: 'Flipkart' },
      fileSlots: [
        { id: 'slot_orders', kind: 'aux', mappings: [], sheets: [sheet('Orders', ['order_item_id', 'sku', 'quantity'])] },
        {
          id: SLOT,
          kind: 'payment',
          mappings: [],
          sheets: [
            sheet('Report Help', ['A', 'B'], false),
            sheet('Orders', ['NEFT ID', 'Order item ID', 'Bank Settlement Value (Rs.) \n= SUM(J:R)', 'Sale Amount (Rs.)']),
            sheet('Ads', ['NEFT ID', 'Settlement Value (Rs.) = SUM(G:K)', 'Campaign / Transaction ID', 'Wallet Redeem (Rs.)']),
            sheet('Storage_Recall', ['NEFT ID', 'Settlement Value(Rs.) \n= SUM(J:K)', 'Listing ID', 'Recall ID']),
            sheet('Value Added Services', ['NEFT ID', 'Settlement Value(Rs.)', 'Service Order ID', 'Total Amount (Rs.)']),
            sheet('TDS', ['NEFT ID', 'Settlement Value (Rs.)', 'ID', 'Claim Date']),
            sheet('MP Fee Rebate', ['NEFT ID', 'Settlement Value (Rs.)', 'Order ID', 'Order item ID']),
            sheet('GST_Details', ['Neft Id', 'Order Item ID/ Listing ID', 'Amount (Rs.)']),
          ],
        },
      ],
    },
  ],
});

test('each sheet gets its own id column and its money column', () => {
  // An Order item ID / Order ID is the Order-Id — never a Site Id.
  assert.deepEqual(siteColumns(['NEFT ID', 'SKU', 'Order ID', 'Order item ID', 'Settlement Value (Rs.)']), { idColumn: null, amountColumn: 'Settlement Value (Rs.)' });
  assert.deepEqual(siteColumns(['NEFT ID', 'Settlement Value (Rs.) = SUM(G:K)', 'Campaign / Transaction ID']), { idColumn: 'Campaign / Transaction ID', amountColumn: 'Settlement Value (Rs.) = SUM(G:K)' });
  assert.equal(siteColumns(['Listing ID', 'Recall ID', 'Settlement Value(Rs.)']).idColumn, 'Listing ID');
  assert.equal(siteColumns(['Service Order ID', 'Total Amount (Rs.)']).amountColumn, 'Total Amount (Rs.)');
});

test('the plan: every money sheet but GST_Details — Orders with no Site Id; the Order report has no money', () => {
  const plan = siteIdAmountPlan(config());
  assert.equal(plan.problem, '');
  // Site Type's column: the sheet's id — an order line's, its Order item ID.
  assert.deepEqual(plan.sheets.map((s) => [s.sheet, s.idColumn, s.typeColumn]), [
    ['Orders', null, 'Order item ID'],
    ['Ads', 'Campaign / Transaction ID', 'Campaign / Transaction ID'],
    ['Storage_Recall', 'Listing ID', 'Listing ID'],
    ['Value Added Services', 'Service Order ID', 'Service Order ID'],
    ['TDS', 'ID', 'ID'],
    ['MP Fee Rebate', null, 'Order item ID'],
  ]);
  assert.deepEqual(plan.relabel, []);
  // An order line's: the column Order-Id is mapped to on that sheet.
  const c = config();
  c.marketplaces[1].fileSlots[1].mappings.push({ sheet: 'MP Fee Rebate', headerId: RESERVED_HEADER_IDS.orderId, sheetHeader: 'Order ID' });
  assert.equal(siteIdAmountPlan(c).sheets.find((s) => s.sheet === 'MP Fee Rebate').typeColumn, 'Order ID');
  assert.deepEqual(plan.skipped.map((s) => s.sheet), ['GST_Details']);
  // Transaction-Id ← every sheet's NEFT ID (GST_Details' "Neft Id" too).
  assert.deepEqual(plan.txn.map((t) => `${t.sheet}:${t.column}`), [
    'Orders:NEFT ID', 'Ads:NEFT ID', 'Storage_Recall:NEFT ID', 'Value Added Services:NEFT ID', 'TDS:NEFT ID', 'MP Fee Rebate:NEFT ID', 'GST_Details:Neft Id',
  ]);
  assert.equal(siteIdAmountPlan({ ...config(), marketplaces: [] }), null);
});

test('Apply: three Our Headers for Flipkart only, mapped sheet by sheet, and their tab — then nothing left to do', () => {
  const next = withSiteIdAmount(config());
  assert.equal(validateGlobalConfig(withMarketplaceHeaderLinks(next)).ok, true);
  const by = (n) => next.headers.find((h) => h.name === n);
  assert.equal(by(SITE_ID).type, 'text');
  assert.equal(by(SITE_AMOUNT).type, 'number');
  assert.equal(by(SITE_TYPE).type, 'text');
  assert.deepEqual(by(SITE_ID).marketplaceSkip, ['mp_ms']);
  const subId = by('Flipkart_Site Id');
  const subType = by('Flipkart_Site Type');
  const subAmount = by('Flipkart_Site Amount');
  // Site Id: the id as it is; Site Type: [sheet]-[its id column].
  assert.equal(sheetLabelOf(subId), '');
  assert.equal(subType.sheetLabel, 'column');
  assert.equal(sheetLabelOf(subAmount), '');
  assert.equal(linkOf(subAmount).headerId, by(SITE_AMOUNT).id);
  assert.ok(!next.headers.some((h) => h.name === 'Meesho_Site Id'));

  const maps = next.marketplaces.find((m) => m.id === 'mp_fk').fileSlots.find((s) => s.id === SLOT).mappings;
  const mapsOf = (h) => maps.filter((m) => m.headerId === h.id).map((m) => `${m.sheet}:${m.sheetHeader}`);
  assert.deepEqual(mapsOf(subId), [
    'Ads:Campaign / Transaction ID', 'Storage_Recall:Listing ID', 'Value Added Services:Service Order ID', 'TDS:ID',
  ]);
  assert.deepEqual(mapsOf(subType), [
    'Orders:Order item ID', 'Ads:Campaign / Transaction ID', 'Storage_Recall:Listing ID', 'Value Added Services:Service Order ID', 'TDS:ID', 'MP Fee Rebate:Order item ID',
  ]);
  assert.equal(maps.filter((m) => m.headerId === subAmount.id).length, 6);
  assert.ok(maps.some((m) => m.headerId === subAmount.id && m.sheet === 'Orders' && m.sheetHeader.startsWith('Bank Settlement Value')));
  assert.equal(maps.filter((m) => m.headerId === RESERVED_HEADER_IDS.transactionId).length, 7);
  // An Order item ID is never a Site Id (Site Type names it: Orders-Order item ID).
  assert.ok(!maps.some((m) => m.headerId === subId.id && /^order (item )?id$/i.test(m.sheetHeader)));
  // The tab: Transaction-Id → Site Id, then Order-Id, Site Type and Site Amount — nothing else.
  const tabs = next.overviewTabs.filter((t) => t.name === SITE_TAB);
  assert.equal(tabs.length, 1);
  assert.deepEqual(tabs[0].hierarchyHeaderIds, [RESERVED_HEADER_IDS.transactionId, by(SITE_ID).id]);
  assert.deepEqual(tabs[0].headerIds, [RESERVED_HEADER_IDS.orderId, by(SITE_TYPE).id, by(SITE_AMOUNT).id]);
  assert.equal(tabs[0].totals[by(SITE_AMOUNT).id].mode, 'sum');
  assert.equal(siteIdAmountPlan(next), null);

  // A Site Settlement tab made before Order-Id was in it gets Order-Id first.
  const old = { ...next, overviewTabs: next.overviewTabs.map((t) => (t.name === SITE_TAB ? { ...t, headerIds: [by(SITE_TYPE).id, by(SITE_AMOUNT).id] } : t)) };
  const fix = siteIdAmountPlan(old);
  assert.equal(fix.tabNeedsOrderId, true);
  const fixed = withSiteIdAmount(old, fix);
  assert.deepEqual(fixed.overviewTabs.find((t) => t.name === SITE_TAB).headerIds, [RESERVED_HEADER_IDS.orderId, by(SITE_TYPE).id, by(SITE_AMOUNT).id]);
  assert.equal(siteIdAmountPlan(fixed), null);

  // A sheet added later brings the offer back — for that sheet only.
  const more = structuredClone(next);
  more.marketplaces[1].fileSlots[1].sheets.push(sheet('Fines', ['NEFT ID', 'Settlement Value(Rs.)', 'Transaction ID']));
  const plan = siteIdAmountPlan(more);
  assert.deepEqual(plan.sheets.filter((s) => Object.values(s.new).some(Boolean)).map((s) => s.sheet), ['Fines']);
  const again = withSiteIdAmount(more, plan);
  assert.equal(again.headers.filter((h) => h.name === SITE_ID).length, 1);
  assert.equal(again.overviewTabs.filter((t) => t.name === SITE_TAB).length, 1);
  assert.equal(siteIdAmountPlan(again), null);
});

test('a header shows the sheet its value came from as its Sheet name setting says', () => {
  const src = (s, column) => ({ src: `${SLOT}::${s}`, column, slot: SLOT, sheet: s });
  const header = {
    ...makeHeader({ name: 'Flipkart_Site Type', type: 'text' }),
    mappedFrom: { sources: [src('Orders', 'Order item ID'), src('Ads', 'Campaign / Transaction ID')], exact: true },
  };
  const ads = { orderId: 'NONORDER:x', src: `${SLOT}::Ads`, meta: { 'Campaign / Transaction ID': 'SPWT26', 'NEFT ID': 'N1' } };
  const order = { orderId: '338', src: `${SLOT}::Orders`, meta: { 'Order item ID': '338' } };
  const as = (sheetLabel, row) => readHeaderFromRow({ ...header, sheetLabel }, row);
  assert.equal(as('', ads), 'SPWT26');
  assert.equal(as('prefix', ads), 'Ads-SPWT26');
  assert.equal(as('name', ads), 'Ads');
  // Site Type: the sheet and the column the id was read from.
  assert.equal(as('column', ads), 'Ads-Campaign / Transaction ID');
  assert.equal(as('column', order), 'Orders-Order item ID');
  // A line with nothing in the mapped column shows nothing.
  assert.equal(as('column', { ...ads, meta: { 'NEFT ID': 'N1' } }), undefined);
  // Saved before `sheetLabel`: sheetPrefix / sheetName still read — a chosen label wins.
  assert.equal(readHeaderFromRow({ ...header, sheetPrefix: true }, order), 'Orders-338');
  assert.equal(readHeaderFromRow({ ...header, sheetName: true }, ads), 'Ads');
  assert.equal(readHeaderFromRow({ ...header, sheetPrefix: true, sheetLabel: '' }, ads), 'SPWT26');
});

test('an earlier Apply — Site Id with the sheet in front, Site Type the sheet from its money column — is put right; a label the admin chose is kept', () => {
  const next = withSiteIdAmount(config());
  const slotOf = (cfg) => cfg.marketplaces[1].fileSlots[1];
  const idOf = (cfg, name) => cfg.headers.find((h) => h.name === name).id;
  // The state before: as the first Apply left it.
  const old = structuredClone(next);
  const typeId = idOf(old, 'Flipkart_Site Type');
  old.headers = old.headers.map((h) => {
    const bare = { ...h };
    delete bare.sheetLabel;
    if (h.name === 'Flipkart_Site Id') return { ...bare, sheetPrefix: true };
    if (h.name === 'Flipkart_Site Type') return { ...bare, sheetName: true };
    if (h.name === SITE_ID) return { ...h, description: 'The id of the line in its own sheet, with the sheet name in front — Ads-<Campaign ID>, Storage_Recall-<Listing ID>, a Services sheet-<Service Order ID>…' };
    if (h.name === SITE_TYPE) return { ...h, description: 'my own words' };
    return h;
  });
  const amountOf = new Map(slotOf(old).mappings.filter((m) => m.headerId === idOf(old, 'Flipkart_Site Amount')).map((m) => [m.sheet, m.sheetHeader]));
  slotOf(old).mappings = slotOf(old).mappings.map((m) => (m.headerId === typeId ? { ...m, sheetHeader: amountOf.get(m.sheet) } : m));

  const plan = siteIdAmountPlan(old);
  assert.deepEqual(plan.relabel.map((r) => [r.name, r.from, r.to]), [[SITE_ID, 'prefix', ''], [SITE_TYPE, 'name', 'column']]);
  assert.equal(plan.unmap.length, 6); // Site Type off the money columns
  assert.ok(plan.sheets.every((s) => s.new.type && !s.new.id && !s.new.amount));
  const fixed = withSiteIdAmount(old, plan);
  assert.equal(validateGlobalConfig(withMarketplaceHeaderLinks(fixed)).ok, true);
  const by = (n) => fixed.headers.find((h) => h.name === n);
  assert.equal(by('Flipkart_Site Id').sheetLabel, '');
  assert.ok(!('sheetPrefix' in by('Flipkart_Site Id')));
  assert.equal(by('Flipkart_Site Type').sheetLabel, 'column');
  assert.ok(!('sheetName' in by('Flipkart_Site Type')));
  assert.deepEqual(slotOf(fixed).mappings.filter((m) => m.headerId === typeId).map((m) => m.sheetHeader), slotOf(next).mappings.filter((m) => m.headerId === typeId).map((m) => m.sheetHeader));
  // The Description an earlier Apply wrote is put right; the admin's own is kept.
  assert.equal(by(SITE_ID).description, next.headers.find((h) => h.name === SITE_ID).description);
  assert.equal(by(SITE_TYPE).description, 'my own words');
  assert.equal(siteIdAmountPlan(fixed), null);

  // The admin puts the sheet in front of Site Id again (Edit › Sheet name): kept.
  const own = { ...fixed, headers: fixed.headers.map((h) => (h.name === 'Flipkart_Site Id' ? { ...h, sheetLabel: 'prefix' } : h)) };
  assert.equal(siteIdAmountPlan(own), null);
});

// The id headers made one per sheet before Site Id: "Campaign ID" (with a
// Flipkart and a Meesho header under it) mapped to Ads' id column, "Service
// Item Id" to GST_Details', and "TDS ID" — which a formula still uses.
function withOldIds() {
  const c = config();
  const our = (name) => ({ ...makeHeader({ name, type: 'number' }), id: `hdr_${name.replace(/\W/g, '')}` });
  const sub = (base, mp, mpName) => ({ ...makeHeader({ name: `${mpName}_${base.name}`, type: 'number' }), id: `${base.id}_${mp}`, marketplaceLink: { marketplaceId: mp, headerId: base.id } });
  const campaign = our('Campaign ID');
  const service = our('Service Item Id');
  const tds = our('TDS ID');
  const subs = [sub(campaign, 'mp_fk', 'Flipkart'), sub(campaign, 'mp_ms', 'Meesho'), sub(service, 'mp_fk', 'Flipkart'), sub(tds, 'mp_fk', 'Flipkart')];
  campaign.fromHeaders = [subs[0].id, subs[1].id];
  service.fromHeaders = [subs[2].id];
  tds.fromHeaders = [subs[3].id];
  const uses = { ...makeHeader({ name: 'TDS Check', type: 'formula' }), formula: 'SUM([Flipkart_TDS ID])' };
  c.headers.push(campaign, service, tds, ...subs, uses);
  c.overviewTabs = [{ id: 'ov_fk', name: 'Flipkart', headerIds: [RESERVED_HEADER_IDS.orderId, campaign.id, service.id, RESERVED_HEADER_IDS.transactionId], hierarchyHeaderIds: [RESERVED_HEADER_IDS.orderId], fixedHeaderId: RESERVED_HEADER_IDS.orderId }];
  const slot = c.marketplaces[1].fileSlots[1];
  slot.mappings = [
    { sheet: 'Ads', headerId: subs[0].id, sheetHeader: 'Campaign / Transaction ID' },
    { sheet: 'Ads', headerId: RESERVED_HEADER_IDS.transactionId, sheetHeader: 'NEFT ID' },
    { sheet: 'GST_Details', headerId: subs[2].id, sheetHeader: 'Order Item ID/ Listing ID' },
    { sheet: 'TDS', headerId: subs[3].id, sheetHeader: 'ID' },
  ];
  return c;
}

test('the old per-sheet id headers go — families, mappings, tab picks — unless a formula uses one', () => {
  const c = withOldIds();
  const plan = siteIdAmountPlan(c);
  assert.deepEqual(plan.remove.map((r) => [r.header.name, r.family.length]), [['Campaign ID', 3], ['Service Item Id', 2]]);
  assert.deepEqual(plan.keep.map((k) => k.header.name), ['Flipkart_TDS ID']);

  const next = withSiteIdAmount(c, plan);
  assert.equal(validateGlobalConfig(withMarketplaceHeaderLinks(next)).ok, true);
  const names = next.headers.map((h) => h.name);
  for (const gone of ['Campaign ID', 'Flipkart_Campaign ID', 'Meesho_Campaign ID', 'Service Item Id', 'Flipkart_Service Item Id']) assert.ok(!names.includes(gone), gone);
  assert.ok(names.includes('Flipkart_TDS ID') && names.includes('TDS ID'));
  const maps = next.marketplaces[1].fileSlots[1].mappings;
  assert.ok(maps.some((m) => m.headerId === RESERVED_HEADER_IDS.transactionId));
  // Only the Site headers read Ads' id column now.
  assert.deepEqual(maps.filter((m) => m.sheetHeader === 'Campaign / Transaction ID').map((m) => next.headers.find((h) => h.id === m.headerId)?.name).sort(), ['Flipkart_Site Id', 'Flipkart_Site Type']);
  // Off the Overview Tab they were in; the Site headers live in their own tab.
  const byId = new Map(next.headers.map((h) => [h.id, h.name]));
  assert.deepEqual(next.overviewTabs[0].headerIds.map((id) => byId.get(id)), ['Order-Id', 'Transaction-Id']);
  assert.equal(siteIdAmountPlan(next), null);
});

test('Site Id mapped to an Order item ID (an earlier Apply) comes off', () => {
  const c = config();
  const first = withSiteIdAmount(c);
  const subId = first.headers.find((h) => h.name === 'Flipkart_Site Id');
  first.marketplaces[1].fileSlots[1].mappings.push(
    { sheet: 'Orders', headerId: subId.id, sheetHeader: 'Order item ID' },
    { sheet: 'MP Fee Rebate', headerId: subId.id, sheetHeader: 'Order item ID' },
  );
  const plan = siteIdAmountPlan(first);
  assert.equal(plan.unmap.length, 2);
  const fixed = withSiteIdAmount(first, plan);
  assert.ok(!fixed.marketplaces[1].fileSlots[1].mappings.some((m) => m.headerId === subId.id && m.sheetHeader === 'Order item ID'));
  assert.equal(siteIdAmountPlan(fixed), null);
});

// ── the NEFT Amount Title Card ─────────────────────────────────────────────

test('Apply makes a NEFT Amount card (Site Amount added up) that opens the Site Settlement tab, on the Flipkart tab', () => {
  const c = config();
  c.overviewTabs = [{ id: 'ov_bank', name: 'Banking', headerIds: [], titleCardIds: [], hierarchyHeaderIds: [RESERVED_HEADER_IDS.transactionId], fixedHeaderId: RESERVED_HEADER_IDS.transactionId }, { id: 'ov_fk', name: 'Flipkart', headerIds: [], titleCardIds: ['tc_old'], hierarchyHeaderIds: [RESERVED_HEADER_IDS.transactionId], fixedHeaderId: RESERVED_HEADER_IDS.transactionId }];
  c.titleCards = [{ id: 'tc_old', name: 'Old', mainValue: { type: 'formula', formula: '1', format: 'int' }, subValue: { type: 'formula', formula: '', format: 'int' } }];
  const plan = siteIdAmountPlan(c);
  assert.equal(plan.card, null);
  assert.equal(plan.host.name, 'Flipkart');
  const next = withSiteIdAmount(c, plan);
  assert.equal(validateGlobalConfig(withMarketplaceHeaderLinks(next)).ok, true);
  const card = next.titleCards.find((x) => x.name === NEFT_CARD);
  const tab = next.overviewTabs.find((t) => t.name === SITE_TAB);
  assert.equal(card.mainValue.formula, `[${SITE_AMOUNT}]`);
  assert.equal(card.openTabId, tab.id);
  assert.deepEqual(cardTabTarget(next, card), { id: tab.id, name: SITE_TAB, overview: true });
  assert.deepEqual(next.overviewTabs.find((t) => t.name === 'Flipkart').titleCardIds, ['tc_old', card.id]);
  assert.deepEqual(next.overviewTabs.find((t) => t.name === 'Banking').titleCardIds, []);
  assert.equal(siteIdAmountPlan(next), null);

  // A NEFT Amount card of the admin's own that opens nothing gets linked — not a second one.
  const own = { ...next, titleCards: next.titleCards.map((x) => (x.id === card.id ? { ...x, openTabId: '' } : x)) };
  const fix = siteIdAmountPlan(own);
  assert.equal(fix.cardNeedsLink, true);
  const linked = withSiteIdAmount(own, fix);
  assert.equal(linked.titleCards.filter((x) => x.name === NEFT_CARD).length, 1);
  assert.equal(linked.titleCards.find((x) => x.name === NEFT_CARD).openTabId, tab.id);
  assert.equal(siteIdAmountPlan(linked), null);
});

test('a card opens a Tab or an Overview Tab — none when its tab is gone', () => {
  const cfg = { tabs: [{ id: 't1', name: 'Upload' }], overviewTabs: [{ id: 'o1', name: 'Banking' }] };
  assert.deepEqual(linkableTabs(cfg).map((t) => [t.id, t.overview]), [['t1', false], ['o1', true]]);
  assert.equal(cardTabTarget(cfg, { openTabId: 'o1' }).name, 'Banking');
  assert.equal(cardTabTarget(cfg, { openTabId: 'gone' }), null);
  assert.equal(cardTabTarget(cfg, {}), null);
});
