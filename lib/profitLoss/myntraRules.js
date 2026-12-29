import { accountInMarketplace } from './brands';

// ── Myntra rules ──────────────────────────────────────────────────────────
// Rules that apply to Myntra only. Every other marketplace is left as it is.
// Each rule here is also shown on the dashboard's Rules page (rulesInfo.js
// FILTER_RULES.myntra), so nothing is hidden. Pure.
//
// Myntra's files: the Seller Orders Report (one line per order item — the
// only one with a "size" column, filled on every line), the Return Delivery
// Report and Seller Returns Report (a SKU, no size), and the Payment file
// (no SKU, no size).
//
// Rule 1 — Upload File & Cost Sheet tab and the SKU Cost sheet download
//   (asked on 2026-12-29): a SKU line comes from Seller Orders Report rows
//   only. A return or payment whose order is not in an uploaded Orders
//   Report (placed in an earlier month) made a line with a blank Size. Told
//   by the Size: a row has one only when its order's Orders Report line is
//   in it. Only that tab's table and that sheet — Title Cards and every
//   other tab still count every row.

export const MYNTRA = 'Myntra';
export const MYNTRA_UPLOAD_RULE = 'Myntra: a SKU line on the Upload File & Cost Sheet tab, and in the SKU Cost sheet download, comes from the Seller Orders Report only — the one Myntra file with a Size. A return or payment whose order is not in an uploaded Seller Orders Report makes no line there.';

// Is this a Myntra row? By its Account Name ("Myntra_<Brand>"), else — a row
// saved before rows had one — by its platform.
export function isMyntraRow(row) {
  const company = String(row?.company ?? '').trim();
  if (company) return accountInMarketplace(company, MYNTRA);
  return String(row?.platform ?? '').trim().toLowerCase() === MYNTRA.toLowerCase();
}

// Rule 1: the rows that table and sheet are built from. `sizeOf(row)` = the
// row's Size ('' when none). Same array back when no row is left out.
export function myntraUploadRows(rows, { sizeOf } = {}) {
  if (!Array.isArray(rows) || typeof sizeOf !== 'function') return rows;
  const kept = rows.filter((r) => !isMyntraRow(r) || String(sizeOf(r) ?? '').trim() !== '');
  return kept.length === rows.length ? rows : kept;
}
