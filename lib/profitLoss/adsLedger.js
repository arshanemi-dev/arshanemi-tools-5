import { normHeader, num, parseNumberish, readCell, toISODate } from '@/data/platforms/canonical';

// Ads cost from the marketplace's own Payment sheet (Meesho: the "Ads Cost"
// tab of the Payments export), shared out onto the orders it paid for.
//
// Match Deduction Duration (the spend date) to Order Date for the same
// Meesho account. Each distinct Order ID receives one share, on its FIRST
// Order Date (an exchange's later line doesn't take a second). Deduction
// Date is retained for reference only.

// The ledger is a plain list, kept per account (company = the upload's
// "MarketPlace_Brand" tag) and saved with the user's settings:
//   { key, company, spendDate, deductDate, campaignId, adCost, gst, total }
// `total` is what was deducted (Ad Cost incl. credits + GST), positive.

const COLS = {
  spendDate: ['deductionduration', 'spenddate', 'adspenddate'],
  deductDate: ['deductiondate'],
  campaignId: ['campaignid'],
  adCost: ['adcost'],
  credits: ['creditswaiversdiscounts'],
  gst: ['gst'],
  total: ['totaladscost', 'totaladcost'],
};

const toPaise = (n) => Math.round((Number(n) || 0) * 100);
const fromPaise = (p) => p / 100;

function headerIndexes(cells) {
  const norm = cells.map((c) => normHeader(c));
  const at = {};
  for (const [field, names] of Object.entries(COLS)) {
    const i = norm.findIndex((n) => names.includes(n));
    if (i !== -1) at[field] = i;
  }
  return at;
}

const isAdsHeader = (at) => at.campaignId != null && at.spendDate != null && (at.total != null || at.adCost != null);

// One sheet's lines (arrays of cells, header row somewhere near the top) →
// ledger entries, or [] when it isn't an ads sheet. The legend line under
// the header ("A", "B", "(A + B)") and blank lines have no date, so they are
// skipped.
export function readAdsLines(lines) {
  const top = Math.min(lines.length, 15);
  let headerAt = -1;
  let at = null;
  for (let i = 0; i < top; i += 1) {
    const found = headerIndexes(lines[i] || []);
    if (isAdsHeader(found)) { headerAt = i; at = found; break; }
  }
  if (!at) return [];

  const byKey = new Map();
  for (const line of lines.slice(headerAt + 1)) {
    const cell = (field) => (at[field] != null ? readCell(line?.[at[field]]) : undefined); // """X""" → X, trimmed
    const spendDate = toISODate(cell('spendDate'));
    if (!spendDate) continue;
    const deductDate = toISODate(cell('deductDate')) || null;
    const campaignId = String(cell('campaignId') ?? '').trim();
    const adCost = Math.abs(num(cell('adCost')));
    const credits = Math.abs(num(cell('credits')));
    const gst = Math.abs(num(cell('gst')));
    const totalCell = parseNumberish(cell('total'));
    const total = Number.isFinite(totalCell) ? Math.abs(totalCell) : Math.max(adCost - credits, 0) + gst;
    if (!total) continue;
    // The same campaign twice on one day in one file is two real charges.
    const key = `${spendDate}|${campaignId}|${deductDate || ''}`;
    const prev = byKey.get(key);
    if (prev) {
      prev.adCost = fromPaise(toPaise(prev.adCost) + toPaise(adCost));
      prev.gst = fromPaise(toPaise(prev.gst) + toPaise(gst));
      prev.total = fromPaise(toPaise(prev.total) + toPaise(total));
    } else {
      byKey.set(key, { key, spendDate, deductDate, campaignId, adCost, gst, total });
    }
  }
  return [...byKey.values()];
}

// A parsed workbook's ads entries. `byTab` = parseAllTabs' parsed tabs (an
// ads tab the slot's settings already read is used as is); `rawLinesOf(name)`
// reads any other tab whose name says "ads" straight off the file — the slot
// may exclude that tab, or point its header row at the orders' layout.
export function readAdsLedger(sheetNames, byTab, rawLinesOf) {
  const out = [];
  for (const name of sheetNames) {
    const tab = byTab?.[name];
    if (tab?.headerRow?.length && isAdsHeader(headerIndexes(tab.headerRow))) {
      out.push(...readAdsLines([tab.headerRow, ...(tab.rows || []).map((r) => tab.headerRow.map((h) => r[h]))]));
      continue;
    }
    if (/\bads?\b|advert/i.test(name) && rawLinesOf) out.push(...readAdsLines(rawLinesOf(name) || []));
  }
  return out;
}

// The saved ledger with a new upload's entries laid over it: an entry for
// the same account + day + campaign + deduction is replaced (uploading a
// month again doesn't double it), everything else is kept.
export function mergeAdsLedger(prev, incoming, company = '') {
  const tagged = (incoming || []).map((e) => ({ ...e, company: e.company ?? company ?? '' }));
  const keyOf = (e) => `${e.company || ''}|${e.key}`;
  const next = new Map((Array.isArray(prev) ? prev : []).map((e) => [keyOf(e), e]));
  for (const e of tagged) next.set(keyOf(e), e);
  return [...next.values()].sort((a, b) => (a.spendDate < b.spendDate ? -1 : a.spendDate > b.spendDate ? 1 : 0));
}

// Cheap identity for the allocation cache (the worker gets a fresh copy of
// the ledger with every message).
export function adsLedgerSignature(ledger) {
  if (!Array.isArray(ledger) || !ledger.length) return '';
  return ledger.map((e) => `${e.company || ''}|${e.key}|${e.total}`).join('\n');
}

// ── allocation ────────────────────────────────────────────────────────────
function metaValue(row, names) {
  const meta = row.meta || {};
  for (const k in meta) {
    if (!names.includes(normHeader(k))) continue;
    const v = meta[k];
    if (v != null && String(v).trim() !== '') return v;
  }
  return undefined;
}

// "Order source" = Ad order — shown for information only; the split goes
// over every distinct order placed on the spend date, ad or not.
export function isAdOrderRow(row) {
  const v = normHeader(metaValue(row, ['ordersource']) ?? '');
  return v === 'ad' || v === 'ads' || v.includes('adorder');
}

const joinUnique = (values) => [...new Set(values.filter(Boolean))].join(', ');

// The ads split is for Meesho only: a row read as Meesho, or uploaded under
// a Meesho account ("Meesho_<Brand>").
// An Account Name as compared: trimmed, case-blind ("Meesho_C " = "meesho_c").
const accountKey = (v) => String(v ?? '').trim().toLowerCase();
// Are two Account Names one account? The same rule the hub deletes an
// account's data by (deleteMarketplaceCompany in the hub's lib/db.js).
export const sameAccount = (a, b) => accountKey(a) === accountKey(b);

export const isMeeshoRow = (row) => row?.platform === 'meesho' || /^meesho(_|$)/i.test(String(row?.company ?? '').trim());

// Allocate in whole paise so the shares add up to each day's total.
const dayKey = (company, day) => `${accountKey(company)}\u0000${day}`;

export function allocateAds(rows, ledger) {
  if (!Array.isArray(ledger) || !ledger.length) return { rows, days: [], adOrders: [] };

  // Each order on ONE day: its first Order Date. An exchange comes back in
  // Meesho's Order File as a second line under the same Order Id, dated the
  // day the replacement went out — the order (and the ads that brought it)
  // is the first day's; on both days it took two shares.
  const firstDay = new Map(); // account + Order Id → { day, idx, company }
  (rows || []).forEach((row, idx) => {
    if (!isMeeshoRow(row)) return;
    const day = toISODate(row.orderDate);
    const orderId = String(row.orderId ?? '').trim();
    if (!day || !orderId) return;
    const k = `${accountKey(row.company)}\u0000${orderId}`;
    const seen = firstDay.get(k);
    if (!seen || day < seen.day) firstDay.set(k, { day, idx, company: row.company, orderId });
  });
  const ordersByDay = new Map();
  for (const { day, idx, company, orderId } of firstDay.values()) {
    const key = dayKey(company, day);
    if (!ordersByDay.has(key)) ordersByDay.set(key, new Map());
    ordersByDay.get(key).set(orderId, idx);
  }

  const spend = new Map();
  for (const e of ledger) {
    const day = toISODate(e?.spendDate);
    if (!day) continue;
    const k = dayKey(e.company, day);
    if (!spend.has(k)) spend.set(k, { company: e.company || '', day, spendDate: day, paise: 0, entries: [] });
    const s = spend.get(k);
    s.paise += toPaise(e.total);
    s.entries.push(e);
  }

  const charge = new Map(); // row idx → { paise, nefts, campaigns, spendDates, deductDates, company, date }
  const days = [];
  for (const s of [...spend.values()].sort((a, b) => (a.spendDate < b.spendDate ? -1 : a.spendDate > b.spendDate ? 1 : 0))) {
    const orders = [...(ordersByDay.get(dayKey(s.company, s.day))?.values() || [])];
    days.push({ company: s.company, spendDate: s.spendDate, endDate: s.spendDate, amount: fromPaise(s.paise), targetDate: orders.length ? s.day : null, orders: orders.length });
    if (!orders.length) continue;

    const campaigns = s.entries.map((e) => e.campaignId);
    const spendDates = s.entries.map((e) => e.spendDate);
    // Equal shares per distinct order in whole paise; the odd paise go to the
    // first rows so the shares add up to the day's ads cost exactly.
    const base = Math.floor(s.paise / orders.length);
    let rest = s.paise - base * orders.length;
    for (const idx of orders) {
      const row = rows[idx];
      const txn = metaValue(row, ['transactionid']) ?? row.settlementId;
      const c = charge.get(idx) || { paise: 0, nefts: [], campaigns: [], spendDates: [], deductDates: [], company: s.company, date: s.day };
      c.paise += base + (rest > 0 ? 1 : 0);
      if (rest > 0) rest -= 1;
      if (txn != null && String(txn).trim()) c.nefts.push(String(txn).trim());
      c.campaigns.push(...campaigns);
      c.spendDates.push(...spendDates);
      c.deductDates.push(...s.entries.map((e) => e.deductDate));
      charge.set(idx, c);
    }
  }

  const adOrders = [...charge.values()].map((c) => ({ company: c.company, date: c.date, charged: true }));
  if (!charge.size) return { rows, days, adOrders };
  const out = rows.slice();
  for (const [idx, c] of charge) {
    const row = rows[idx];
    const adsAlloc = {
      cost: fromPaise(c.paise),
      neftIds: joinUnique(c.nefts),
      campaignIds: joinUnique(c.campaigns),
      spendDates: joinUnique(c.spendDates),
      deductDates: joinUnique(c.deductDates),
    };
    out[idx] = {
      ...row,
      adsAlloc,
      meta: {
        ...row.meta,
        'Ads Cost (Allocated)': adsAlloc.cost,
        'Ads NEFT ID': adsAlloc.neftIds,
        'Ads Campaign ID': adsAlloc.campaignIds,
        'Ads Spend Date': adsAlloc.spendDates,
        'Ads Deduction Date': adsAlloc.deductDates,
      },
    };
  }
  return { rows: out, days, adOrders };
}

// The dashboard's ads summary line for the filters on screen (account and
// the date range — a spend date counts when it falls inside the range).
export function summarizeAds({ days = [], adOrders = [] } = {}, { company = 'all', dateFrom = null, dateTo = null } = {}) {
  if (!days.length) return null;
  const inRange = (d) => !d || ((!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo));
  // One account picked → only that account's ads (by Account Name).
  const ofCompany = (c) => company === 'all' || accountKey(c) === accountKey(company);
  const shown = days.filter((d) => ofCompany(d.company) && inRange(d.spendDate));
  if (!shown.length) return null;
  let total = 0;
  let allocated = 0;
  const unallocatedDays = [];
  for (const d of shown) {
    total += toPaise(d.amount);
    if (d.targetDate) allocated += toPaise(d.amount);
    else unallocatedDays.push({ spendDate: d.spendDate, endDate: d.endDate || d.spendDate, amount: d.amount });
  }
  const orders = adOrders.filter((o) => ofCompany(o.company) && inRange(o.date));
  return {
    total: fromPaise(total),
    allocated: fromPaise(allocated),
    unallocated: fromPaise(total - allocated),
    unallocatedDays,
    carried: [],
    adOrders: orders.length,
    chargedOrders: orders.length,
  };
}
