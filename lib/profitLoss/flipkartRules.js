import { accountInMarketplace } from './brands';

// ── Flipkart rules ────────────────────────────────────────────────────────
// Rules that apply to Flipkart only. Every other marketplace is left as it
// is. Each rule here is also shown on the dashboard's Rules page
// (rulesInfo.js FILTER_RULES.flipkart), so nothing is hidden. Pure.
//
// Flipkart has two files:
//  - Order Report (sheet "Orders") — one line per order item; its status is
//    order_item_status (DELIVERED, CANCELLED, RETURNED, RETURN_REQUESTED…).
//    Template Settings map it to Flipkart_Status, so "Status" reads it.
//  - Settled Transaction Report — the payments. Its "Return Type" goes to
//    Flipkart_Return Type only; it is NOT used as the order's status.
//
// Rule 1 — Product cost by the Order Report status (asked on 2026-12-25):
//   The Product Cost, Product GST In and Final Product Cost of a Flipkart
//   order follow its Order Report status (order_item_status) only:
//     CANCELLED          → no product cost
//     RETURNED           → no product cost
//     RETURN_REQUESTED   → no product cost (asked on 2026-12-25 too)
//     DELIVERED, SHIPPED… → keeps its cost
//   An order with no Order Report line (only a Settled Transaction Report
//   row) has no status, so it keeps its cost. Upload the Order Report for
//   the month to take the cost off its cancelled and returned orders.
//   Cancelled takes the cost off only when no line of the order went out —
//   the same as every marketplace (skuCosts.js withoutCameBackCosts, which
//   calls flipkartCostStatus for a Flipkart row).
//
// Rule 2 — Upload File & Cost Sheet tab and the SKU Cost sheet download
//   (asked on 2026-12-25): the same orders (CANCELLED, RETURNED,
//   RETURN_REQUESTED) make no SKU line there. A SKU whose only orders are
//   such orders is not in the list; a SKU with a Delivered order still is.
//   Only that tab's table and that sheet — Title Cards and every other tab
//   still count every row (flipkartUploadRows).

export const FLIPKART = 'Flipkart';

// Is this a Flipkart row? By its Account Name ("Flipkart_<Brand>"), else —
// a row saved before rows had one — by its platform.
export function isFlipkartRow(row) {
  const company = String(row?.company ?? '').trim();
  if (company) return accountInMarketplace(company, FLIPKART);
  return String(row?.platform ?? '').trim().toLowerCase() === FLIPKART.toLowerCase();
}

const letters = (v) => String(v ?? '').toLowerCase().replace(/[^a-z]/g, '');

// The Order Report statuses that take the product cost off.
export const FLIPKART_NO_COST_STATUSES = ['CANCELLED', 'RETURNED', 'RETURN_REQUESTED'];

// What a Flipkart Order Report status means for the product cost:
//   'returned'  — RETURNED / RETURN_REQUESTED: (coming) back, no cost
//   'cancelled' — CANCELLED: no cost when no line of the order went out
//   'sent'      — a product went out and is not back (keeps the cost)
//   null        — blank: says nothing
export function flipkartCostStatus(status) {
  const s = letters(status);
  if (!s) return null;
  if (s.startsWith('return') || s.startsWith('rto')) return 'returned';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  return 'sent';
}

export const FLIPKART_COST_RULE = 'Flipkart: Product Cost, Product GST In and Final Product Cost follow the Order Report status (order_item_status) only. CANCELLED, RETURNED and RETURN_REQUESTED → no product cost. DELIVERED and every other status → the cost stays. The Settled Transaction Report’s Return Type is not used for this. An order with no Order Report line keeps its cost.';

export const FLIPKART_UPLOAD_RULE = 'Flipkart: orders whose Order Report status is CANCELLED, RETURNED or RETURN_REQUESTED make no SKU line on the Upload File & Cost Sheet tab or in the SKU Cost sheet download. A SKU with a Delivered order still has its line.';

// The Flipkart orders (Account Name + Order Id) that take no product cost —
// one line RETURNED / RETURN_REQUESTED, or CANCELLED with no line that went
// out. `statusOf(row)` = the template's Status (the Order Report's
// order_item_status), `orderIdOf(row)` = its Order Id.
const orderKey = (r, orderIdOf) => {
  const own = orderIdOf ? orderIdOf(r) : null;
  const id = String((own != null && String(own).trim() !== '' ? own : r?.orderId) ?? '').trim();
  return id ? `${String(r?.company ?? '').trim().toLowerCase()}\u0000${id}` : null;
};
export function flipkartNoCostOrders(rows, { statusOf = null, orderIdOf = null } = {}) {
  const seen = new Map(); // key → { returned, cancelled, sent }
  if (!Array.isArray(rows) || typeof statusOf !== 'function') return new Set();
  for (const r of rows) {
    if (!isFlipkartRow(r)) continue;
    const key = orderKey(r, orderIdOf);
    if (!key) continue;
    const kind = flipkartCostStatus(statusOf(r));
    if (!kind) continue;
    const s = seen.get(key) || { returned: false, cancelled: false, sent: false };
    s[kind] = true;
    seen.set(key, s);
  }
  const out = new Set();
  for (const [key, s] of seen) if (s.returned || (s.cancelled && !s.sent)) out.add(key);
  return out;
}

// Rule 2: the rows the Upload tab's table and the SKU Cost sheet use —
// every row but those of such Flipkart orders. Same array back when nothing
// is left out.
export function flipkartUploadRows(rows, readers = {}) {
  const gone = flipkartNoCostOrders(rows, readers);
  if (!gone.size) return rows;
  const kept = rows.filter((r) => !(isFlipkartRow(r) && gone.has(orderKey(r, readers.orderIdOf))));
  return kept.length === rows.length ? rows : kept;
}
