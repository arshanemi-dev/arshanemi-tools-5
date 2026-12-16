import { makeHeader, makeOverviewTab, makeTitleCard, RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { normHeader } from '@/data/platforms/canonical';
import { SKIP_KEY, formulaUsages, headerNameProblem, withoutHeaders } from './headerUsage';
import { finalHeaderName, linkOf, linkedHeadersOf, withMarketplaceHeaderAdded } from './marketplaceHeaderLinks';
import { withAddedMappings, withoutHeaderMappings } from './marketplaceHeaders';
import { sheetLabelChosen, sheetLabelOf, withSheetLabel } from './sheetLabel';
import { withMarketplaceConfig } from './versionMarketplaces';

// Asked for on 2026-12-16 — Flipkart's Settled Transaction Report has, beside
// its Orders sheet, a sheet for each other kind of money (Ads, Storage_Recall,
// Fines, the Services sheets…), each with an id of its own (Listing ID,
// Campaign ID, Service Order ID…) and a money column of its own. Three
// headers put them all in one place:
//
//   - "Site Id" (Text) — the line's own id, as its sheet has it ("SPWT2606…",
//     "LSTBLO…", "SO123"). Never an Order item ID / Order ID — that is the
//     Order-Id;
//   - "Site Type" (Text) — the sheet the line came from and the column its
//     id is in ("Ads-Campaign / Transaction ID", "Storage_Recall-Listing
//     ID"): its Flipkart header has `sheetLabel: 'column'` (sheetLabel.js),
//     mapped to the sheet's id column — an order line's is the column its
//     Order-Id is read from ("Orders-Order item ID");
//   - "Site Amount" (Number) — the sheet's money: its Settlement Value, else
//     its Total Amount / Amount.
//
// (Until 2026-12-16 Site Id had the sheet's name in front and Site Type was
// the sheet's name alone, mapped to the money column: Apply puts a header
// left so right — a label the admin chose since is kept.)
//
// The Orders sheet gets Site Type and Site Amount (its Bank Settlement
// Value) but no Site Id: its lines are orders, and the Order-Id is their id.
// GST_Details is left out — it only splits up the fees already in the
// other sheets. Transaction-Id is mapped to every sheet's NEFT ID (it was the
// Orders sheet's only — an Ads / Fines line read none). The id headers made
// earlier one per sheet
// ("Campaign ID", "TDS ID", "Service Item Id"… with every marketplace's
// header under each) are removed with their mappings — Site Id holds them
// all now — unless a formula still uses one.
//
// A new Overview Tab "Site Settlement" shows only these: Transaction-Id →
// Site Id (its two levels), Order-Id, Site Type and Site Amount (its
// columns) — the admin may lay it out again (Transaction-Id alone, the rest
// columns: every line of a payout, orders too). Order-Id is never a level:
// an Ads / Fines line has none, and a level hides a row blank on it. A Site
// Settlement tab without Order-Id gets it as its first column.
//
// A Title Card "NEFT Amount" — every line's Site Amount added up (under it:
// how many NEFT payouts) — opens the Site Settlement tab when clicked
// (titleCardLinks.js). It goes on the Flipkart tab.
//
// Each is an Our Header with a Flipkart header under it, mapped sheet by
// sheet; other marketplaces are on its "left out on purpose" list (SKIP_KEY).
// Template Settings › Header shows the plan (SiteIdAmountBanner.jsx) and
// "Apply" puts it in the editor — nothing is saved until Save New Version. A
// sheet added later shows the banner again. All pure.

export const SITE_ID = 'Site Id';
export const SITE_TYPE = 'Site Type';
export const SITE_AMOUNT = 'Site Amount';
export const SITE_TAB = 'Site Settlement';
export const NEFT_CARD = 'NEFT Amount';
const CARD_HOSTS = ['Flipkart'];
const MARKETPLACE = 'Flipkart';

// The three headers: `column` = which of the sheet's columns each Flipkart
// header is mapped to, `label` = what its Flipkart header shows of the sheet
// (sheetLabel.js; none given — a Number — left as it is).
export const SITE_HEADERS = [
  { key: 'id', name: SITE_ID, type: 'text', column: 'idColumn', label: '', description: 'The id of the line in its own sheet, as the sheet has it — its Campaign / Transaction ID (Ads), Listing ID (Storage_Recall), Service Order ID (a Services sheet)… Site Type says which.' },
  { key: 'type', name: SITE_TYPE, type: 'text', column: 'typeColumn', label: 'column', description: 'The sheet the line came from and the column its id is in — Ads-Campaign / Transaction ID, Storage_Recall-Listing ID, Orders-Order item ID…' },
  { key: 'amount', name: SITE_AMOUNT, type: 'number', column: 'amountColumn', description: 'The money of the line in its own sheet — its Settlement Value (Orders: Bank Settlement Value), else its Total Amount.' },
];
// What an earlier Apply wrote in the Our Headers' Description — put right by
// Apply (one the admin wrote is kept).
const OLD_DESCRIPTIONS = {
  id: ['The id of the line in its own sheet, with the sheet name in front — Ads-<Campaign ID>, Storage_Recall-<Listing ID>, a Services sheet-<Service Order ID>…'],
  type: ['The sheet the line came from — Ads, Storage_Recall, Fines, a Services sheet…'],
  amount: ['The money of the line in its own sheet (not the Orders sheet) — its Settlement Value, else its Total Amount.'],
};
// A Site header's Flipkart header showing other than its `label` — left so by
// an earlier Apply (or made just now), not chosen by the admin since.
const needsLabel = (sub, def) => def.label !== undefined && !!sub && !sheetLabelChosen(sub) && sheetLabelOf(sub) !== def.label;

// The id column, best first (compared through normHeader: "Campaign /
// Transaction ID" → "campaigntransactionid"). No Order item ID / Order ID.
const ID_COLUMNS = ['listingid', 'campaigntransactionid', 'campaignid', 'serviceorderid', 'transactionid', 'claimid', 'recallid', 'id'];
// The money column, best first — a column that STARTS with one of these
// ("Settlement Value (Rs.) = SUM(G:K)").
const AMOUNT_COLUMNS = ['banksettlementvalue', 'settlementvalue', 'totalamount', 'amount'];
// `ids`: the sheet's old id headers still go (GST_Details' Service Item Id).
const SKIP_SHEETS = [
  { test: /gst.?details/i, why: 'only splits up the fees already in the other sheets — its amounts would be counted twice', ids: true },
];
// The order lines: Site Type + Site Amount, no Site Id (the Order-Id is it),
// and their id headers are never "old id headers".
const ORDER_SHEET = /^orders$/i;
const isNeftColumn = (c) => normHeader(c) === 'neftid';
// An order's own id — the Order-Id, never a Site Id, never an "old id header".
const ORDER_ID_COLUMN = /^order(item)?id$/;
// A column holding an id ("Listing ID", "Service Order ID") — not the payout's
// NEFT ID, not an order's id.
const isIdColumn = (c) => { const n = normHeader(c); return n.endsWith('id') && n !== 'neftid' && !ORDER_ID_COLUMN.test(n); };
const KEEP_IDS = new Set(Object.values(RESERVED_HEADER_IDS));

const norm = (s) => String(s ?? '').trim().toLowerCase();
const named = (headers, name) => (headers || []).find((h) => !linkOf(h) && norm(h.name) === norm(name)) || null;

const columnLike = (headers, keys, starts = false) => {
  const cols = (headers || []).map((c) => ({ c, n: normHeader(c) }));
  for (const k of keys) {
    const hit = cols.find(({ n }) => (starts ? n.startsWith(k) : n === k));
    if (hit) return hit.c;
  }
  return null;
};

// The id + money column of one sheet's headers → { idColumn, amountColumn }
// (either null when the sheet has none).
export function siteColumns(sheetHeaders) {
  return { idColumn: columnLike(sheetHeaders, ID_COLUMNS), amountColumn: columnLike(sheetHeaders, AMOUNT_COLUMNS, true) };
}

// The column an order line's id is in on a sheet (Orders, MP Fee Rebate):
// the one Order-Id is mapped to there, else its Order item ID / Order ID.
function orderIdColumn(slot, sh) {
  const cols = sh.headers || [];
  const mapped = (slot.mappings || []).find((m) => m.headerId === RESERVED_HEADER_IDS.orderId && m.sheet === sh.name);
  return (mapped && cols.find((c) => norm(c) === norm(mapped.sheetHeader))) || columnLike(cols, ['orderitemid', 'orderid']);
}

const isMapped = (slot, sheet, headerId, column) =>
  (slot.mappings || []).some((m) => m.headerId === headerId && m.sheet === sheet && norm(m.sheetHeader) === norm(column));

// → null when there is nothing to do, else
// { marketplace,
//   site: { id|type|amount: { def, our (null = to be made), sub (Flipkart's, null = to be made) } },
//   sheets: [{ slot, sheet, idColumn, typeColumn (its id — an order line's
//   Order item ID), amountColumn, orders, new: { id, type, amount } }],
//   relabel: [{ key, name, from, to }] (Flipkart headers to show the sheet
//   otherwise — sheetLabel.js),
//   skipped: [{ slot, sheet, why }],
//   txn: [{ slot, sheet, column }] (NEFT ID columns Transaction-Id is mapped to now),
//   unmap: [mapping…] (Site headers on a left-out sheet or column — off),
//   remove: [{ header, family: [header…] }] (the old id headers going),
//   keep: [{ header, why }] (old id headers a formula still uses),
//   tab (the Site Settlement tab, null = to be made),
//   tabNeedsOrderId (it is there but without Order-Id),
//   card (the NEFT Amount card, null = to be made), cardNeedsLink (it doesn't
//   open the Site Settlement tab yet), host (the tab the card goes on, null =
//   none), problem }
export function siteIdAmountPlan(config) {
  const mp = (config?.marketplaces || []).find((m) => norm(m.name) === norm(MARKETPLACE));
  if (!mp) return null;
  const headers = config.headers || [];
  const site = {};
  for (const def of SITE_HEADERS) {
    const our = named(headers, def.name);
    site[def.key] = { def, our, sub: our ? linkedHeadersOf(headers, our.id).get(mp.id) || null : null };
  }
  const subIds = SITE_HEADERS.map((d) => site[d.key].sub?.id).filter(Boolean);

  const sheets = [];
  const skipped = [];
  for (const slot of mp.fileSlots || []) {
    for (const sh of slot.sheets || []) {
      if (!sh || sh.include === false) continue;
      const cols = siteColumns(sh.headers);
      if (!cols.amountColumn) continue; // no money (the Order report) — nothing to bring
      const skip = SKIP_SHEETS.find((s) => s.test.test(sh.name));
      if (skip) { skipped.push({ slot, sheet: sh.name, why: skip.why, ids: skip.ids }); continue; }
      const orders = ORDER_SHEET.test(sh.name);
      if (orders) cols.idColumn = null;
      cols.typeColumn = cols.idColumn || orderIdColumn(slot, sh);
      const fresh = {};
      for (const def of SITE_HEADERS) {
        const col = cols[def.column];
        fresh[def.key] = !!col && !(site[def.key].sub && isMapped(slot, sh.name, site[def.key].sub.id, col));
      }
      sheets.push({ slot, sheet: sh.name, ...cols, orders, new: fresh });
    }
  }
  // Transaction-Id on every sheet's NEFT ID — left-out ones too (GST_Details).
  const txn = [];
  for (const slot of mp.fileSlots || []) {
    for (const sh of slot.sheets || []) {
      if (!sh || sh.include === false) continue;
      const column = (sh.headers || []).find(isNeftColumn);
      if (column && !isMapped(slot, sh.name, RESERVED_HEADER_IDS.transactionId, column)) txn.push({ slot, sheet: sh.name, column });
    }
  }
  // A Site header's mapping that shouldn't be: on a left-out sheet (an
  // earlier Apply mapped Orders), or on another column than its own now
  // (Site Id on MP Fee Rebate's Order item ID; Site Type on a money column).
  const wanted = new Map(sheets.map((s) => [`${s.slot.id}::${s.sheet}`, s]));
  const unmap = [];
  for (const slot of mp.fileSlots || []) {
    for (const m of slot.mappings || []) {
      const def = SITE_HEADERS.find((d) => site[d.key].sub?.id === m.headerId);
      if (!def) continue;
      const s = wanted.get(`${slot.id}::${m.sheet}`);
      if (!s || norm(s[def.column]) !== norm(m.sheetHeader)) unmap.push(m);
    }
  }
  const { remove, keep } = oldIdHeaders(config, mp, [...sheets.filter((s) => !s.orders), ...skipped.filter((s) => s.ids)], subIds);
  const tab = (config.overviewTabs || []).find((t) => norm(t.name) === norm(SITE_TAB)) || null;
  const tabNeedsOrderId = !!tab && ![...(tab.headerIds || []), ...(tab.hierarchyHeaderIds || [])].includes(RESERVED_HEADER_IDS.orderId);

  const card = (config.titleCards || []).find((c) => norm(c.name) === norm(NEFT_CARD)) || null;
  const cardNeedsLink = !!card && (!tab || card.openTabId !== tab.id);
  const host = CARD_HOSTS.map((n) => (config.overviewTabs || []).find((t) => norm(t.name) === norm(n)) || (config.tabs || []).find((t) => norm(t.name) === norm(n))).find(Boolean) || null;

  const relabel = SITE_HEADERS.filter((d) => needsLabel(site[d.key].sub, d))
    .map((d) => ({ key: d.key, name: d.name, from: sheetLabelOf(site[d.key].sub), to: d.label }));
  const made = SITE_HEADERS.every((d) => site[d.key].sub);
  const nothingToDo = made && !relabel.length && tab && !tabNeedsOrderId && !sheets.some((s) => Object.values(s.new).some(Boolean)) && !unmap.length && !remove.length && !txn.length && card && !cardNeedsLink;
  if (nothingToDo || !sheets.length) return null;

  const problem = SITE_HEADERS.map((d) => {
    const { our, sub } = site[d.key];
    if (!our) return headerNameProblem(config, null, d.name);
    if (d.type === 'text' ? our.type !== 'text' && our.type !== 'alphanumeric' : our.type !== d.type) return `“${d.name}” is not a ${d.type === 'text' ? 'Text' : 'Number'} header`;
    return sub ? '' : headerNameProblem(config, null, finalHeaderName(mp.name, d.name));
  }).find(Boolean) || '';
  return { marketplace: mp, site, sheets, relabel, skipped, txn, unmap, remove, keep, tab, tabNeedsOrderId, card, cardNeedsLink, host, problem };
}

// The id headers made one per sheet before Site Id: a header mapped to an id
// column of one of `sheets` (not Order-Id / Transaction-Id, not an order's
// id, not a Site header). Each goes with its whole family — its Our Header and
// every marketplace's header under it — when nothing outside that family uses
// it: no formula, no mapping on another sheet or marketplace. Else only that
// header goes, and when a formula names even that, it stays (`keep`).
function oldIdHeaders(config, mp, sheets, siteIds) {
  const headers = config.headers || [];
  const byId = new Map(headers.map((h) => [h.id, h]));
  const ours = new Set(sheets.map((s) => `${s.slot.id}::${s.sheet}`));
  const found = new Set();
  for (const s of sheets) {
    for (const m of s.slot.mappings || []) {
      if (m.sheet !== s.sheet || !isIdColumn(m.sheetHeader) || KEEP_IDS.has(m.headerId) || siteIds.includes(m.headerId)) continue;
      if (byId.has(m.headerId)) found.add(m.headerId);
    }
  }
  const mapsOf = (id) => (config.marketplaces || []).flatMap((x) => (x.fileSlots || []).flatMap((slot) =>
    (slot.mappings || []).filter((m) => m.headerId === id).map((m) => ({ mp: x.id, at: `${slot.id}::${m.sheet}` }))));
  // A formula outside `family` (another header's, a Title Card's) names `h`.
  const usedOutside = (h, family) => formulaUsages({ ...config, headers: [h, ...headers.filter((x) => !family.has(x.id))] }, h).length > 0;
  const mappedOutside = (h) => mapsOf(h.id).some((m) => m.mp !== mp.id || !ours.has(m.at));

  const remove = [];
  const keep = [];
  const done = new Set();
  for (const id of found) {
    if (done.has(id)) continue;
    const h = byId.get(id);
    const base = linkOf(h) ? byId.get(linkOf(h).headerId) : null;
    const members = base ? [base, ...linkedHeadersOf(headers, base.id).values()] : [h];
    const family = new Set(members.map((x) => x.id));
    for (const x of members) done.add(x.id);
    if (members.every((x) => !usedOutside(x, family) && !mappedOutside(x))) { remove.push({ header: base || h, family: members }); continue; }
    if (usedOutside(h, new Set([h.id])) || mappedOutside(h)) keep.push({ header: h, why: 'a formula or another mapping still uses it' });
    else remove.push({ header: h, family: [h] });
  }
  return { remove, keep };
}

// An Our Header made for Flipkart only: every other marketplace on its
// "left out on purpose" list, so the editor doesn't make one for it.
function ourHeader(config, mp, def) {
  const others = (config.marketplaces || []).filter((m) => m.id !== mp.id).map((m) => m.id);
  return {
    ...makeHeader({ name: def.name, type: def.type }),
    description: def.description,
    details: '',
    ...(others.length ? { [SKIP_KEY]: others } : {}),
  };
}

// The Flipkart header under Our Header `base` — made when missing.
function withSub(config, base, mp) {
  const have = linkedHeadersOf(config.headers, base.id).get(mp.id);
  if (have) return { config, id: have.id };
  const made = withMarketplaceHeaderAdded(config, base.id, mp.id);
  return { config: made.config, id: made.header?.id || null };
}

// The Site Settlement Overview Tab: Transaction-Id → Site Id, then Order-Id,
// Site Type and Site Amount (added up in the Total row) — nothing else.
function siteTab(config, ids) {
  const order = Math.max(0, ...[...(config.tabs || []), ...(config.overviewTabs || [])].map((t) => Number(t.order) || 0)) + 1;
  return {
    ...makeOverviewTab(SITE_TAB, order),
    fixedHeaderId: RESERVED_HEADER_IDS.transactionId,
    hierarchyHeaderIds: [RESERVED_HEADER_IDS.transactionId, ids.id],
    headerIds: [RESERVED_HEADER_IDS.orderId, ids.type, ids.amount],
    totals: { [RESERVED_HEADER_IDS.orderId]: { mode: 'none' }, [ids.type]: { mode: 'none' }, [ids.amount]: { mode: 'sum' } },
  };
}

// The plan done — the config as it is when there's nothing to do or it
// can't be done.
export function withSiteIdAmount(config, plan = siteIdAmountPlan(config)) {
  if (!plan || plan.problem) return config;
  const mp = plan.marketplace;
  // The old id headers go first — with their mappings in every marketplace.
  const goneIds = new Set(plan.remove.flatMap((r) => r.family.map((h) => h.id)));
  let next = withoutHeaders(config, [...goneIds]);
  next = { ...next, marketplaces: (next.marketplaces || []).map((x) => ({ ...x, ...withoutHeaderMappings(x, goneIds) })) };
  if (plan.unmap.length) {
    const off = new Set(plan.unmap);
    next = withMarketplaceConfig(next, mp.id, (mc) => ({
      ...mc,
      fileSlots: mc.fileSlots.map((slot) => ({ ...slot, mappings: (slot.mappings || []).filter((m) => !off.has(m)) })),
    }));
  }

  const ourIds = {};
  const subIds = {};
  for (const def of SITE_HEADERS) {
    let our = plan.site[def.key].our;
    if (!our) {
      our = ourHeader(next, mp, def);
      next = { ...next, headers: [...next.headers, our] };
    }
    const made = withSub(next, our, mp);
    if (!made.id) return config;
    next = made.config;
    ourIds[def.key] = our.id;
    subIds[def.key] = made.id;
    const stale = OLD_DESCRIPTIONS[def.key] || [];
    next = {
      ...next,
      headers: next.headers.map((h) => {
        if (h.id === made.id && needsLabel(h, def)) return withSheetLabel(h, def.label);
        if (h.id === our.id && stale.includes(h.description)) return { ...h, description: def.description };
        return h;
      }),
    };
  }

  next = withMarketplaceConfig(next, mp.id, (mc) => {
    let out = mc;
    for (const def of SITE_HEADERS) {
      const cols = plan.sheets.filter((s) => s[def.column]).map((s) => ({ slotId: s.slot.id, sheet: s.sheet, name: s[def.column] }));
      out = withAddedMappings(out, subIds[def.key], cols);
    }
    return withAddedMappings(out, RESERVED_HEADER_IDS.transactionId, plan.txn.map((t) => ({ slotId: t.slot.id, sheet: t.sheet, name: t.column })));
  });
  let tabId = plan.tab?.id;
  if (!plan.tab) {
    const made = siteTab(next, ourIds);
    tabId = made.id;
    next = { ...next, overviewTabs: [...(next.overviewTabs || []), made] };
  } else if (plan.tabNeedsOrderId) {
    next = {
      ...next,
      overviewTabs: next.overviewTabs.map((t) => (t.id === plan.tab.id
        ? { ...t, headerIds: [RESERVED_HEADER_IDS.orderId, ...(t.headerIds || [])], totals: { ...(t.totals || {}), [RESERVED_HEADER_IDS.orderId]: { mode: 'none' } } }
        : t)),
    };
  }
  return withNeftCard(next, plan, tabId);
}

// The NEFT Amount Title Card, opening the Site Settlement tab — made (on the
// Flipkart tab) when there is none, else just linked.
function withNeftCard(config, plan, tabId) {
  if (plan.card) {
    if (!plan.cardNeedsLink) return config;
    return { ...config, titleCards: config.titleCards.map((c) => (c.id === plan.card.id ? { ...c, openTabId: tabId } : c)) };
  }
  const card = {
    ...makeTitleCard(NEFT_CARD),
    mainValue: { type: 'formula', formula: `[${SITE_AMOUNT}]`, format: 'money' },
    subValue: { type: 'formula', formula: 'COUNTUNIQUE([Transaction-Id])', format: 'int' },
    description: `Every line of every NEFT payout added up (${SITE_AMOUNT}). Under it: how many NEFT payouts. Click to open ${SITE_TAB}.`,
    openTabId: tabId,
  };
  const put = (list) => (list || []).map((t) => (plan.host && t.id === plan.host.id ? { ...t, titleCardIds: [...(t.titleCardIds || []), card.id] } : t));
  return { ...config, titleCards: [...(config.titleCards || []), card], tabs: put(config.tabs), overviewTabs: put(config.overviewTabs) };
}
