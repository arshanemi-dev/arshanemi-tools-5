import { RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { STATUS, parseNumberish } from '@/data/platforms/canonical';
import { LOW_SETTLEMENT_KEY } from '@/data/fixedHeaders';

// "Low Settlement Order-Id" — a built-in header (data/fixedHeaders.js, key
// LOW_SETTLEMENT_KEY) asked for on 2026-12-14. It shows an order's Order-Id
// when the marketplace paid LESS for it than it should have:
//   - the order is settled — one of its rows has a Transaction-Id;
//   - the order RECEIVED a payment (asked on 2026-12-25) — one of its rows
//     has an Order Wise Settlement above ₹0. An order whose only rows are
//     money taken back (a Flipkart Sale Amount of −353, Bank Settlement
//     −350.98, order 338527622957494100 — its sale was paid in a month not
//     uploaded) received nothing here, so it is not a low settlement;
//   - it never came back — no row of it says return, RTO, exchange,
//     replacement or cancelled (Status, Return Type, the row's own status;
//     Myntra's cancelled Status is "F");
//   - what was paid for it — its "Order Wise Settlement" over ALL its rows
//     (a sale and its later corrections are rows of their own) — is less
//     than its SKU's Min Payout, or, with no Min Payout typed for the SKU,
//     its Final Product Cost (asked on 2026-12-25 — it was the Product
//     Cost): Product Cost + Product GST In, else Product Cost × (1 + GST %).
//     The Low Settlement Amount header uses the same floor
//     (lowSettlementAmountFix.js).
// Blank on every other order. An order is its Account Name + Order-Id, so
// one order's rows are judged together, whatever the date filter shows.
//
// Worked out here, once per resolve, and stamped on the rows of the orders
// it finds (`row[LOW_SETTLEMENT_ROW_KEY]` = the Order-Id) —
// resolveTemplate.js readHeaderValue shows that. Only when a tab shows the
// header (or a formula reads it): nothing to do otherwise. Pure.

export { LOW_SETTLEMENT_KEY };
export const LOW_SETTLEMENT_ROW_KEY = 'lowSettlementId';

const SETTLEMENT = 'order wise settlement';
const STATUS_NAME = 'status';
const RETURN_TYPE = 'return type';
const CAME_BACK_TEXT = /return|rto|exchange|replace|cancel/i;
const CAME_BACK = new Set([STATUS.RETURN, STATUS.REFUND, STATUS.RTO, STATUS.CANCELLED]);

const norm = (s) => String(s ?? '').trim().toLowerCase();
const filled = (v) => v != null && String(v).trim() !== '';
const numberOf = (v) => (v === '' || v == null || typeof v === 'boolean' ? NaN : typeof v === 'number' ? v : parseNumberish(v));
const positive = (v) => Number.isFinite(v) && v > 0;

// A row's Final Product Cost: its own, else Product Cost + Product GST In,
// else Product Cost × (1 + Product GST % / 100), else Product Cost.
export function finalCostOf(c) {
  if (!c) return NaN;
  if (positive(c.finalCost)) return c.finalCost;
  if (!positive(c.cogs)) return NaN;
  if (positive(c.costGst)) return c.cogs + c.costGst;
  if (positive(c.gstPct)) return c.cogs + (c.cogs * c.gstPct) / 100;
  return c.cogs;
}

// Is the header shown in a tab / Overview tab, or read by a formula?
function inUse(config, header) {
  const id = header.id;
  const ref = `[${norm(header.name)}]`;
  for (const t of [...(config.tabs || []), ...(config.overviewTabs || [])]) {
    if ((t.headerIds || []).includes(id) || (t.hierarchyHeaderIds || []).includes(id) || t.fixedHeaderId === id) return true;
  }
  return (config.headers || []).some((h) => h.type === 'formula' && norm(h.formula).includes(ref));
}

// `read(header, row)` — the template's row reader (resolveTemplate
// rowValueReader). → the rows, those of a low-settled order copied with
// its Order-Id stamped on; the same array when there are none.
export function withLowSettlement(config, rows, read) {
  const headers = config?.headers || [];
  const header = headers.find((h) => h.fixedKey === LOW_SETTLEMENT_KEY);
  if (!header || !Array.isArray(rows) || !rows.length || !inUse(config, header)) return rows;
  const ours = (name) => headers.find((h) => !h.marketplaceLink && norm(h.name) === name) || null;
  const settlementH = ours(SETTLEMENT);
  if (!settlementH) return rows;
  const statusH = ours(STATUS_NAME);
  const returnH = ours(RETURN_TYPE);
  const orderH = headers.find((h) => h.id === RESERVED_HEADER_IDS.orderId) || null;
  const txnH = headers.find((h) => h.id === RESERVED_HEADER_IDS.transactionId) || null;

  const orderIdOf = (r) => {
    const own = orderH ? read(orderH, r) : null;
    return String((filled(own) ? own : r.orderId) ?? '').trim();
  };
  const orders = new Map(); // account + order id → { id, settled, back, paid, any, received, minPayout, cost }
  for (const r of rows) {
    const id = orderIdOf(r);
    if (!id) continue;
    const key = `${norm(r.company)}\u0000${id}`;
    let o = orders.get(key);
    if (!o) { o = { id, settled: false, back: false, paid: 0, any: false, received: false, minPayout: NaN, cost: NaN }; orders.set(key, o); }
    if (!o.settled && (filled(r.settlementId) || (txnH && filled(read(txnH, r))))) o.settled = true;
    if (!o.back) {
      const status = statusH ? read(statusH, r) : '';
      const kind = returnH ? read(returnH, r) : '';
      o.back = CAME_BACK.has(r.status) || CAME_BACK_TEXT.test(String(status ?? '')) || CAME_BACK_TEXT.test(String(kind ?? '')) || String(status ?? '').trim() === 'F';
    }
    const paid = numberOf(read(settlementH, r));
    if (Number.isFinite(paid)) { o.paid += paid; o.any = true; if (paid > 0) o.received = true; }
    if (!positive(o.minPayout) && positive(r.skuCost?.minPayout)) o.minPayout = r.skuCost.minPayout;
    if (!positive(o.cost)) { const fc = finalCostOf(r.skuCost); if (positive(fc)) o.cost = fc; }
  }
  const low = new Map();
  for (const [key, o] of orders) {
    const floor = positive(o.minPayout) ? o.minPayout : o.cost;
    if (o.settled && !o.back && o.received && positive(floor) && o.paid < floor) low.set(key, o.id);
  }
  if (!low.size) return rows;
  return rows.map((r) => {
    const id = orderIdOf(r);
    const hit = id ? low.get(`${norm(r.company)}\u0000${id}`) : undefined;
    return hit ? { ...r, [LOW_SETTLEMENT_ROW_KEY]: hit } : r;
  });
}
