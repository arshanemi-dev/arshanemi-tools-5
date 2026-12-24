import { toISODate } from '@/data/platforms/canonical';

// The toolbar's "From Date" box (Upload Sheet & Cost tab, after Brand): when
// it is filled, an uploaded file's rows dated BEFORE it are not added — not
// shown, not saved, not charged. A row's date is its Order Date, else (a row
// with none) its Settlement Date; a row with neither is added, as there is
// nothing to judge it by. Only new uploads — rows already saved stay. Pure.
//
// One exception: an order already in the dashboard (or in this same upload)
// with a row dated on/after From Date keeps ALL its rows. A Payment File row
// carries the order's FIRST order date (an exchange paid in October can say
// 28 September) while its Order File line says the exchange date (04
// October) — skipping the payment would leave that order showing in October
// with no settlement. Same order = same Account Name + Order-Id.
//
// `from` = 'YYYY-MM-DD' or '' (box empty: every row is added).
// `keepOrders` = a Set made by ordersFromDate (orders to keep whole), or null.
// → { rows, skipped } — `rows` is the same array when nothing is left out.
export function rowsFromDate(rows, from, keepOrders = null) {
  const start = toISODate(from);
  if (!start || !Array.isArray(rows)) return { rows, skipped: 0 };
  const kept = rows.filter((r) => {
    const day = rowDay(r);
    if (!day || day >= start) return true;
    const key = orderKey(r);
    return Boolean(key && keepOrders?.has(key));
  });
  return kept.length === rows.length ? { rows, skipped: 0 } : { rows: kept, skipped: rows.length - kept.length };
}

// The orders (Account Name + Order-Id) that have a row dated on/after `from`
// in any of the row lists given — their earlier-dated rows are kept too.
export function ordersFromDate(from, ...rowLists) {
  const start = toISODate(from);
  const keys = new Set();
  if (!start) return keys;
  for (const list of rowLists) {
    for (const r of Array.isArray(list) ? list : []) {
      const day = rowDay(r);
      if (!day || day < start) continue;
      const key = orderKey(r);
      if (key) keys.add(key);
    }
  }
  return keys;
}

function rowDay(r) {
  return toISODate(r?.orderDate) || toISODate(r?.settlementDate);
}

function orderKey(r) {
  const id = String(r?.orderId ?? '').trim().toLowerCase();
  if (!id) return '';
  return `${String(r?.company ?? '').trim().toLowerCase()}\u0000${id}`;
}
