import { toISODate } from '@/data/platforms/canonical';
import { sourceValue, sourcesOf } from './rowSources';
import { rowOrderRef, rowTxnRef } from './resolveTemplate';
import { isMeeshoRow } from './meeshoRules';

// An order's date is the day it was FIRST ordered: the earliest Order Date any
// uploaded sheet gives for its Order Id. When it is exchanged or sent again,
// the new line carries the day of that (Meesho's Orders file: DELIVERED 2 Oct,
// DOOR_STEP_EXCHANGED 16 Oct) — an exchange date, never the order's date. An
// order first placed on 24 Sep and exchanged on 1 Oct is September's: its
// Payment file still says 24 Sep. The same whatever was uploaded first. Pure.
// EXCEPT Meesho (Rule 7 below): its Order File date comes first, even an
// exchange line's.
//
// (An orders file is told by its rows: most have no Transaction Id. The merge
// — mergeRows.js — uses that to describe an order's payments.)

const isDateHeader = (h) => h?.primitive === 'orderDate' || String(h?.name ?? '').trim().toLowerCase().replace(/[^a-z]/g, '') === 'orderdate';

// Every sheet column the template's Order Date (and its marketplace headers) reads.
export function orderDateColumns(headers) {
  const main = headers.find(isDateHeader);
  if (!main) return [];
  const ids = new Set([main.id, ...(main.fromHeaders || []), ...Object.values(main.fromHeadersByMarketplace || {}).flat()]);
  return [...new Set(headers.filter((h) => ids.has(h.id)).flatMap((h) => h.mappedFrom?.sheetHeaders || (h.mappedFrom?.sheetHeader ? [h.mappedFrom.sheetHeader] : [])))];
}

// Which of the sources behind `inputs` (every uploaded + saved row) are orders
// files → Map(source → the columns it has).
export function orderFilesOf(inputs, transactionIdHeader) {
  const seen = new Map(); // source → { n: rows without a Transaction Id minus rows with one, columns }
  for (const r of inputs) {
    const srcs = sourcesOf(r);
    if (srcs.length !== 1 || r.bySource) continue;
    if (!seen.has(srcs[0])) seen.set(srcs[0], { n: 0, columns: new Set() });
    const file = seen.get(srcs[0]);
    file.n += rowTxnRef(r, transactionIdHeader) ? -1 : 1;
    for (const c in r.meta) file.columns.add(c);
  }
  return new Map([...seen].filter(([, f]) => f.n > 0).map(([src, f]) => [src, f.columns]));
}

const orderFileOf = (r, orderFiles) => [...sourcesOf(r), ...Object.keys(r.bySource || {})].find((src) => orderFiles.has(src)) || null;
export const hasOrderFile = (r, orderFiles) => !!orderFileOf(r, orderFiles);

// Only what the orders file said of a merged row's order (its Size, status,
// date…) — none of the payment merged into it.
export function orderPartOf(r, orderFiles) {
  const src = orderFileOf(r, orderFiles);
  const meta = {};
  for (const c of orderFiles.get(src)) {
    const v = sourceValue(r, src, c);
    if (v != null && String(v).trim() !== '') meta[c] = v;
  }
  const { orderDate, productName, brand, company, sku, skuCost } = r;
  return { src, meta, orderDate, productName, brand, company, sku, skuCost };
}

// Meesho Rule 7 — Order Date from the Order File first (asked on 2026-12-24):
//   For a Meesho order whose Order Id is in an Order File, its date is the
//   EARLIEST date the Order File gives for it — even when that line is an
//   exchange (Order File 04-10, Payment File 28-09 → 04-10). Only an order
//   with no Order File line uses the Payment File's date (its earliest).
//   Other marketplaces: the earliest date of any sheet, as before. Shown on
//   the Rules page (rulesInfo.js, MEESHO_ORDER_DATE_RULE).
export const MEESHO_ORDER_DATE_RULE = 'Meesho: the Order Date comes from the Order File first. If the Order Id is in the Order File, its earliest Order File date is used — even when that line is an exchange, and even if the Payment File says an earlier day. Only an order that is not in the Order File uses the Payment File’s Order Date. Other marketplaces: the earliest Order Date of any sheet.';

// `rows` = the merged rows → each with its order's first date as `orderDate`.
// `orderFiles` = orderFilesOf(...) (source → columns): which sheets are
// Order Files, for Meesho Rule 7 above.
// `firstOrderDate` is set on a row whose own sheet says another day, so its
// Order Date column shows the order's date too (resolveTemplate.js). Worked out
// from the sheets' own values each time, so rows saved before come right as
// well. An untouched row stays the same object.
export function withFirstOrderDates(rows, orderIdHeader, headers, orderFiles = null) {
  const columns = orderDateColumns(headers || []);
  const own = new Map(); // row → every date its sheets give
  const first = new Map(); // account + order → its earliest date
  const firstInOrderFile = new Map(); // account + order → its earliest Order File date (Meesho Rule 7)
  const keyOf = (r) => {
    const id = rowOrderRef(r, orderIdHeader);
    return id ? `${String(r.company ?? '').trim().toLowerCase()}\u0000${id}` : null;
  };
  for (const r of rows) {
    const srcs = new Set([...sourcesOf(r), ...Object.keys(r.bySource || {})]);
    const dates = [];
    const orderFileDates = [];
    const add = (v, src) => {
      const d = toISODate(v);
      if (!d) return;
      dates.push(d);
      if (src != null && orderFiles?.has(src)) orderFileDates.push(d);
    };
    for (const c of columns) {
      if (srcs.size) for (const src of srcs) add(sourceValue(r, src, c), src);
      else add(r.meta?.[c]);
    }
    if (r.orderDate && (!dates.length || !srcs.size)) dates.push(r.orderDate);
    own.set(r, dates);
    const key = keyOf(r);
    if (!key) continue;
    for (const d of dates) if (!first.has(key) || d < first.get(key)) first.set(key, d);
    if (isMeeshoRow(r)) for (const d of orderFileDates) if (!firstInOrderFile.has(key) || d < firstInOrderFile.get(key)) firstInOrderFile.set(key, d);
  }
  return rows.map((r) => {
    const key = keyOf(r);
    const date = firstInOrderFile.get(key) ?? first.get(key);
    if (!date || !own.get(r).length) return r; // no order, or a line with no Order Date (it goes by the day it was paid)
    const flag = own.get(r).some((d) => d !== date) ? date : undefined;
    if (r.orderDate === date && r.firstOrderDate === flag) return r;
    const { firstOrderDate: _old, ...rest } = r;
    return { ...rest, orderDate: date, ...(flag ? { firstOrderDate: flag } : {}) };
  });
}
