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
//     RETURN_REQUESTED   → keeps its cost (the product is not back yet)
//     DELIVERED, SHIPPED… → keeps its cost
//   An order with no Order Report line (only a Settled Transaction Report
//   row) has no status, so it keeps its cost. Upload the Order Report for
//   the month to take the cost off its cancelled and returned orders.
//   Cancelled takes the cost off only when no line of the order went out —
//   the same as every marketplace (skuCosts.js withoutCameBackCosts, which
//   calls flipkartCostStatus for a Flipkart row).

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
export const FLIPKART_NO_COST_STATUSES = ['CANCELLED', 'RETURNED'];
// The ones that keep it even though the word "return" is in them.
export const FLIPKART_KEEP_COST_STATUSES = ['RETURN_REQUESTED'];

// What a Flipkart Order Report status means for the product cost:
//   'returned'  — RETURNED: came back, no cost
//   'cancelled' — CANCELLED: no cost when no line of the order went out
//   'sent'      — a product went out and is not back (keeps the cost)
//   null        — blank: says nothing
export function flipkartCostStatus(status) {
  const s = letters(status);
  if (!s) return null;
  if (s === 'returned' || s === 'rto' || s.startsWith('rtocomplete')) return 'returned';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  return 'sent';
}

export const FLIPKART_COST_RULE = 'Flipkart: Product Cost, Product GST In and Final Product Cost follow the Order Report status (order_item_status) only. CANCELLED and RETURNED → no product cost. RETURN_REQUESTED, DELIVERED and every other status → the cost stays. The Settled Transaction Report’s Return Type is not used for this. An order with no Order Report line keeps its cost.';
