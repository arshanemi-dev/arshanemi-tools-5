import { accountInMarketplace } from './brands';
import { leafHeader, normHeader } from '@/data/platforms/canonical';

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
//
// Rule 3 — All Orders counts OD numbers (asked on 2026-12-25): Flipkart's
//   Order-Id is the Order item ID, so one OD order with 3 items was 3
//   orders. Flipkart_All Orders now counts each OD number once (duplicates
//   removed): the Order Report's order_id, the Settled Transaction Report's
//   Order ID — a hidden value, "Flipkart OD Number", on every row that has
//   one. October: 2,185 item lines → 2,135 OD orders. Only All Orders —
//   Delivered, Cancelled, Returned, product costs… still go by item.

// Rule 4 — Dispatch To RTO % counts orders cancelled after dispatch (asked
//   on 2026-12-28): the product left the godown and came back undelivered, so
//   it is an RTO. Nothing to work out here: the Settled Transaction Report
//   says "Logistics Return" for them, which Flipkart_RTO counts, and the
//   Order Report says RETURNED (not CANCELLED), so they stay in Dispatch Order.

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

export const FLIPKART_RTO_PERCENT_RULE = 'Flipkart Dispatch To RTO % = RTO × 100 ÷ Dispatch Order. An order cancelled AFTER dispatch is an RTO: the product left your godown and came back without being delivered (Return Type “Logistics Return”), so it is counted in RTO and in Dispatch Order. An order cancelled BEFORE dispatch (Order Report status CANCELLED) is in neither. A Customer Return is not an RTO.';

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

// ── Rule 3: All Orders counts OD numbers ──────────────────────────────────
export const FLIPKART_OD_FLAG = { id: 'hdr_flipkart_od_number', name: 'Flipkart OD Number' };
export const FLIPKART_ALL_ORDERS_FORMULA = `IF(COUNT([Account Name], "Flipkart*") > 0, COUNTUNIQUE([${FLIPKART_OD_FLAG.name}]), 1/0)`;
export const FLIPKART_ALL_ORDERS_RULE = `Flipkart All Orders counts each OD number once (the Order Report’s order_id, the Settled Transaction Report’s Order ID): one OD order with 2 or 3 items is 1 order. Worked out as ${FLIPKART_ALL_ORDERS_FORMULA}, in place of the formula in Template Settings. Only All Orders — Dispatch Order, Delivered, Cancelled, Returned and product costs still count each item (they read the item count, Flipkart All Order Items, the old formula).`;

// A Flipkart row's OD number — its "order_id" / "Order ID" column (not the
// Order item ID). null when it has none (a Fines or Ads line).
export function flipkartOdOf(row) {
  const meta = row?.meta;
  if (!meta) return null;
  for (const k in meta) {
    if (normHeader(leafHeader(k)) !== 'orderid') continue;
    const v = String(meta[k] ?? '').replace(/["']/g, '').trim();
    if (v) return v.toUpperCase();
  }
  return null;
}

// ONE row of each OD order (per Account Name) reads its OD number as
// Flipkart OD Number (`fixedValues`, resolveTemplate.js readHeaderValue).
// One row only: a Title Card adds up the table's SKU rows, so an OD whose
// items are 2 SKUs would be counted once in each. The row picked is the
// one with the earliest date (Order Date, else its paid date) — a row with
// no date at all only when none has one — then the smallest Order item ID.
// Never saved. The same array back when no row has an OD number.
const dateOfRow = (r) => String(r?.orderDate || r?.settlementDate || '').slice(0, 10);
export function withFlipkartOdNumbers(rows) {
  if (!Array.isArray(rows)) return rows;
  const pick = new Map(); // account ␀ OD → row index
  rows.forEach((r, i) => {
    if (!isFlipkartRow(r)) return;
    const od = flipkartOdOf(r);
    if (!od) return;
    const key = `${String(r.company ?? '').trim().toLowerCase()}\u0000${od}`;
    const j = pick.get(key);
    if (j === undefined) { pick.set(key, i); return; }
    const a = dateOfRow(r), b = dateOfRow(rows[j]);
    const better = a && !b ? true : !a && b ? false : a !== b ? a < b : String(r.orderId ?? '') < String(rows[j].orderId ?? '');
    if (better) pick.set(key, i);
  });
  if (!pick.size) return rows;
  const out = [...rows];
  for (const [key, i] of pick) {
    const od = key.slice(key.indexOf('\u0000') + 1);
    out[i] = { ...rows[i], fixedValues: { ...(rows[i].fixedValues || {}), [FLIPKART_OD_FLAG.id]: od } };
  }
  return out;
}

// The config the numbers are worked out with: Flipkart_All Orders counts
// Flipkart OD Number (added as a hidden header). The same config back when
// it has no Flipkart All Orders header. Kept per config, so caches still hit.
const FLIPKART_CONFIGS = new WeakMap();
const lettersOnly = (s) => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '');
export const FLIPKART_ITEMS_HEADER = { id: 'hdr_flipkart_all_order_items', name: 'Flipkart All Order Items' };
export function withFlipkartHeaders(config) {
  if (!config || typeof config !== 'object' || !Array.isArray(config.headers)) return config;
  if (FLIPKART_CONFIGS.has(config)) return FLIPKART_CONFIGS.get(config);
  const target = config.headers.find((h) => lettersOnly(h?.name) === 'flipkartallorders') || null;
  let out = config;
  if (target && target.formula !== FLIPKART_ALL_ORDERS_FORMULA) {
    // Every OTHER formula that read Flipkart_All Orders (Dispatch Order =
    // All Orders − Cancelled…) keeps counting items: it reads a hidden copy
    // of the old formula, since Cancelled, RTO… count items too.
    const ref = new RegExp(`\\[\\s*${String(target.name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\]`, 'gi');
    const itemsRef = `[${FLIPKART_ITEMS_HEADER.name}]`;
    const has = (id) => config.headers.some((h) => h.id === id);
    out = {
      ...config,
      headers: [
        ...config.headers.map((h) => {
          if (h.id === target.id) return { ...h, type: 'formula', formula: FLIPKART_ALL_ORDERS_FORMULA };
          if (target.formula && h.type === 'formula' && typeof h.formula === 'string' && ref.test(h.formula)) {
            ref.lastIndex = 0;
            return { ...h, formula: h.formula.replace(ref, itemsRef) };
          }
          ref.lastIndex = 0;
          return h;
        }),
        ...(has(FLIPKART_OD_FLAG.id) ? [] : [{ id: FLIPKART_OD_FLAG.id, name: FLIPKART_OD_FLAG.name, type: 'text', format: 'text', isHidden: true, showInTable: false, description: 'Worked out by the dashboard (Flipkart rules): the OD number of the order (order_id / Order ID), on one row of each order.' }]),
        ...(has(FLIPKART_ITEMS_HEADER.id) || !target.formula ? [] : [{ id: FLIPKART_ITEMS_HEADER.id, name: FLIPKART_ITEMS_HEADER.name, type: 'formula', format: target.format || 'int', formula: target.formula, isHidden: true, showInTable: false, description: 'Worked out by the dashboard (Flipkart rules): the order ITEMS — Flipkart_All Orders’ own formula — for Dispatch Order and the other counts by item.' }]),
      ],
    };
  }
  FLIPKART_CONFIGS.set(config, out);
  return out;
}
