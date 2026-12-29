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
//
// Rule 2 — Unsettled by the WHOLE order (asked on 2026-12-29), the Myntra
//   Unsettled Amount and Unsettled Order headers only — the same as Meesho's
//   Rule 6: when any row of the order (same account + Order-Id) has a
//   Transaction-Id (the Payment file's NEFT_Ref), Myntra paid it, so none of
//   its rows is unsettled. Before, an Orders Report line not joined with its
//   payment (no Transaction-Id of its own) was counted as unpaid. Done with
//   a hidden value, "Myntra Paid Order" (Yes on every row of such an order),
//   which the two formulas also ask to be blank — the rest of each formula
//   stays as Template Settings has it. Worked out with the numbers, never
//   saved.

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

// ── Rule 2: Unsettled by the whole order ──────────────────────────────────
export const MYNTRA_PAID_FLAG = { id: 'hdr_myntra_paid_order', name: 'Myntra Paid Order' };
export const MYNTRA_UNSETTLED_RULE = 'Myntra: if any row of the order (same Account Name + Order-Id) has a Transaction-Id (the Payment file’s NEFT_Ref), Myntra paid it, so no row of that order is unsettled — even an Orders Report line saved apart from its payment. Only the Unsettled Order and Unsettled Amount headers work this way.';

const NOT_PAID = /\[\s*Transaction-Id\s*\]\s*,\s*"="/gi;
const UNSETTLED_NAMES = new Set(['myntraunsettledorder', 'myntraunsettledamount']);
const letters = (v) => String(v ?? '').toLowerCase().replace(/[^a-z]/g, '');

// An Unsettled formula that also asks for no payment on any row of the
// order. The same formula back when it already does, or doesn't look for a
// blank Transaction-Id.
export const myntraUnsettledFormula = (formula) => (String(formula ?? '').includes(`[${MYNTRA_PAID_FLAG.name}]`)
  ? formula
  : String(formula ?? '').replace(NOT_PAID, (found) => `${found}, [${MYNTRA_PAID_FLAG.name}], "="`));

// The config the numbers are worked out with: the two headers with that
// formula, and the hidden value they read. The same config back when there
// is nothing to change. Kept per config, so its caches still hit.
const MYNTRA_CONFIGS = new WeakMap();
export function withMyntraHeaders(config) {
  if (!config || typeof config !== 'object' || !Array.isArray(config.headers)) return config;
  if (MYNTRA_CONFIGS.has(config)) return MYNTRA_CONFIGS.get(config);
  let changed = false;
  const headers = config.headers.map((h) => {
    if (!UNSETTLED_NAMES.has(letters(h?.name)) || !h.formula) return h;
    const formula = myntraUnsettledFormula(h.formula);
    if (formula === h.formula) return h;
    changed = true;
    return { ...h, formula };
  });
  if (changed && !headers.some((h) => h.id === MYNTRA_PAID_FLAG.id)) {
    headers.push({ id: MYNTRA_PAID_FLAG.id, name: MYNTRA_PAID_FLAG.name, type: 'text', format: 'text', isHidden: true, showInTable: false, description: 'Worked out by the dashboard (Myntra rules): Yes on every row of an order that has a Transaction-Id on any of its rows (Myntra paid it).' });
  }
  const out = changed ? { ...config, headers } : config;
  MYNTRA_CONFIGS.set(config, out);
  return out;
}

// Every row of a paid order reads Myntra Paid Order = Yes (`fixedValues`,
// resolveTemplate.js readHeaderValue). `orderIdOf(row)` / `txnOf(row)` = its
// Order-Id / Transaction-Id. The same array back when no order is paid.
export function withMyntraPaidOrders(rows, { orderIdOf, txnOf } = {}) {
  if (!Array.isArray(rows) || typeof orderIdOf !== 'function' || typeof txnOf !== 'function') return rows;
  const keyOf = (r) => {
    const id = String(orderIdOf(r) ?? '').trim();
    return id ? `${String(r.company ?? '').trim().toLowerCase()}\u0000${id}` : null;
  };
  const paid = new Set();
  for (const r of rows) {
    if (!isMyntraRow(r) || !String(txnOf(r) ?? '').trim()) continue;
    const key = keyOf(r);
    if (key) paid.add(key);
  }
  if (!paid.size) return rows;
  return rows.map((r) => (isMyntraRow(r) && paid.has(keyOf(r))
    ? { ...r, fixedValues: { ...(r.fixedValues || {}), [MYNTRA_PAID_FLAG.id]: 'Yes' } }
    : r));
}
