import { normHeader, parseNumberish } from '@/data/platforms/canonical';
import { RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { roundCalc } from './precision';
import { rowMarketplaceOf, rowValueReader } from './resolveTemplate';

// Flipkart's Unsettled Amount — what a Flipkart order delivered but not paid
// yet is expected to bring. Meesho's comes off its own sheet (the Listing
// Price of a Delivered order with no Transaction Id — a template formula);
// Flipkart's Order Report has no price at all, and an unpaid order has no
// settlement row yet, so no formula can price it: on its own row (the
// Pending Settlement tab — one row per order) there is nothing to read.
//
// So it is priced here, off everything loaded: a Flipkart row that is
// Delivered (Status) and has no Transaction-Id (its NEFT ID) is worth its
// SKU's average paid Sale Amount per unit (Dispatch Amount — the same
// account's paid rows of that SKU: a Transaction-Id and a sale) × its own
// quantity. A SKU with no paid sale yet stays blank. The amount is put on
// the row under the Flipkart_Unsettled Amount header's id — what
// readHeaderFromRow reads first — so the common Unsettled Amount takes it
// like any other value, on an order's row, a SKU's, and the totals.
//
// Flipkart only, and only while nothing else fills that header: a formula or
// a mapping given to it in Template Settings replaces this.

const FLIPKART_PREFIX = 'flipkart_';
const isBlank = (v) => v == null || String(v).trim() === '';

// What the estimate needs from the reading config (effectiveConfig.js
// readingConfig), or null when it doesn't apply. `sig` changes with it.
export function unsettledEstimatePlan(config) {
  const headers = config?.headers || [];
  const main = headers.find((h) => normHeader(h.name) === 'unsettledamount' && h.fromHeadersByMarketplace && h.marketplaceRouting);
  if (!main) return null;
  const routing = main.marketplaceRouting;
  const marketplaceId = (routing.prefixes || []).find(([prefix]) => prefix === FLIPKART_PREFIX)?.[1];
  const byId = new Map(headers.map((h) => [h.id, h]));
  const sub = (main.fromHeadersByMarketplace[marketplaceId] || []).map((id) => byId.get(id)).find((h) => h?.marketplaceLink?.headerId === main.id);
  // Something else fills it — a formula, a mapping: leave it to that.
  if (!sub || sub.type !== 'number' || String(sub.formula ?? '').trim() || sub.mappedFrom || sub.marketplaceReading) return null;
  const sale = headers.find((h) => normHeader(h.name) === 'dispatchamount');
  const status = headers.find((h) => normHeader(h.name) === 'status');
  const txn = byId.get(RESERVED_HEADER_IDS.transactionId);
  if (!sale || !status || !txn) return null;
  return { routing, marketplaceId, sub, sale, status, txn, headers, sig: JSON.stringify([marketplaceId, sub.id, sale.id, status.id, txn.id]) };
}

// The rows with each unpaid, delivered Flipkart order priced (a new row with
// its estimate under the header's id); every other row as it was.
export function withUnsettledEstimates(rows, plan) {
  if (!plan || !Array.isArray(rows) || !rows.length) return rows;
  const read = rowValueReader(plan.headers);
  const flipkart = (r) => rowMarketplaceOf(r, plan.routing) === plan.marketplaceId;
  const keyOf = (r) => `${String(r.company ?? '').trim().toLowerCase()}\u0000${String(r.sku ?? '').trim().toLowerCase()}`;
  const qtyOf = (r) => (Number.isFinite(r.qty) && r.qty > 0 ? r.qty : 1);
  // Each SKU's paid sales (per account): Σ Sale Amount, Σ quantity.
  const paid = new Map();
  const unpaid = [];
  rows.forEach((r, i) => {
    if (!flipkart(r)) return;
    if (!isBlank(read(plan.txn, r))) {
      const amount = parseNumberish(read(plan.sale, r));
      if (!Number.isFinite(amount) || amount <= 0) return;
      const p = paid.get(keyOf(r)) || { amount: 0, qty: 0 };
      p.amount += amount;
      p.qty += qtyOf(r);
      paid.set(keyOf(r), p);
    } else if (String(read(plan.status, r) ?? '').trim().toLowerCase() === 'delivered') {
      unpaid.push(i);
    }
  });
  if (!unpaid.length || !paid.size) return rows;
  let out = null;
  for (const i of unpaid) {
    const r = rows[i];
    const p = paid.get(keyOf(r));
    if (!p?.qty) continue;
    out ??= [...rows];
    out[i] = { ...r, meta: { ...(r.meta || {}), [plan.sub.id]: roundCalc((p.amount / p.qty) * qtyOf(r)) } };
  }
  return out || rows;
}
