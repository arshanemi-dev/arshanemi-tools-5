import { accountInMarketplace } from './brands';
import { sourcesOf } from './rowSources';

// ── Meesho rules ──────────────────────────────────────────────────────────
// Rules that apply to Meesho only. Every other marketplace is left as it is.
// Each rule here is also shown on the dashboard's Rules page (rulesInfo.js
// tabRules), so nothing is hidden. Pure.
//
// Rule 1 — Upload File & Cost Sheet tab (asked on 2026-12-22):
//   Meesho's SKU list (Account Name → SKU → Size) is built ONLY from the
//   Order File's rows, never from the Payment File's. A payment that joined
//   its order row is part of that order line, so it stays; a payment row
//   with no order row of its own makes no line.
//   And a row with no Size never makes a line of its own ("SKU, no size").
//   The same rows make the SKU Cost sheet download (skuCosts.js
//   marketplaceCostSheet). Only that tab's table and that sheet — Title
//   Cards and every other tab still count every row.

export const MEESHO = 'Meesho';

export const MEESHO_UPLOAD_RULE = 'Meesho: the SKU lines come only from Order File rows that have a Size. Payment File rows with no order row, and rows with no Size, make no line. Other marketplaces: every row.';

// Is this a Meesho row? By its Account Name ("Meesho_<Brand>"), else — a row
// saved before rows had one — by its platform.
export function isMeeshoRow(row) {
  const company = String(row?.company ?? '').trim();
  if (company) return accountInMarketplace(company, MEESHO);
  return String(row?.platform ?? '').trim().toLowerCase() === MEESHO.toLowerCase();
}

// Is a file button an orders file? Its name says "Order" (Meesho's
// "Order File"; its "Payment File" doesn't).
export const isOrderSlotLabel = (label) => /order/i.test(String(label ?? ''));

// Meesho's Order File button ids, from the dashboard's marketplaces
// (`templates` — [{ name | marketplaceName, fileSlots | config.fileSlots }]).
export function meeshoOrderSlots(templates) {
  const ids = [];
  for (const t of templates || []) {
    const name = String(t?.marketplaceName ?? t?.name ?? t?.config?.marketplace?.name ?? '').trim().toLowerCase();
    if (name !== MEESHO.toLowerCase()) continue;
    for (const slot of t.fileSlots || t.config?.fileSlots || []) {
      if (slot?.id && isOrderSlotLabel(slot.label)) ids.push(slot.id);
    }
  }
  return ids;
}

// Did the row come from (or take in) an Order File sheet? true / false; null
// when the row can't say — saved before rows kept their file (rowSources.js).
export function fromOrderSheet(row, orderSlots) {
  const srcs = [...sourcesOf(row), ...Object.keys(row?.bySource || {})];
  if (!srcs.length) return null;
  return srcs.some((src) => orderSlots.has(String(src).split('::')[0]));
}

// Rule 1: the rows the Upload tab's table (and the SKU Cost sheet) is built
// from. `orderSlots` = meeshoOrderSlots (none set up → only the Size check),
// `sizeOf(row)` = the row's Size ('' when none). Same array back when no row
// is left out.
export function meeshoUploadRows(rows, { orderSlots = [], sizeOf } = {}) {
  if (!Array.isArray(rows) || typeof sizeOf !== 'function') return rows;
  const slots = new Set(orderSlots || []);
  const kept = rows.filter((r) => {
    if (!isMeeshoRow(r)) return true;
    if (!String(sizeOf(r) ?? '').trim()) return false;
    return !slots.size || fromOrderSheet(r, slots) !== false;
  });
  return kept.length === rows.length ? rows : kept;
}
