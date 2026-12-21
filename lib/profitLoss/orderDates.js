import { toISODate } from '@/data/platforms/canonical';
import { sourceValue, sourcesOf } from './rowSources';
import { rowTxnRef } from './resolveTemplate';

// An order's date is the one its ORDERS file gives. A Payment file can give
// another for the same order (Meesho: an exchange sent on 1 Oct is paid under
// the first order's 24 Sep), and the merged row kept whichever row it was
// built on — so the same two files counted 6039, 6024 or 5999 October orders,
// by which was uploaded first. Pure.
//
// An orders file is told by its rows: most have no Transaction Id. A merged
// row keeps what each file said (rowSources.js), so saved rows come right too.

const isDateHeader = (h) => h?.primitive === 'orderDate' || String(h?.name ?? '').trim().toLowerCase().replace(/[^a-z]/g, '') === 'orderdate';

// Every sheet column the template's Order Date (and its marketplace headers) reads.
function orderDateColumns(headers) {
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

// `rows` = the merged rows, `orderFiles` = orderFilesOf(…) of what they were
// made from. An untouched row stays the same object.
export function withOrderFileDates(rows, orderFiles, headers) {
  const columns = orderDateColumns(headers || []);
  if (!columns.length || !orderFiles.size) return rows;
  return rows.map((r) => {
    if (!r.bySource) return r; // its files agree on everything
    const dates = [];
    for (const src of new Set([...sourcesOf(r), ...Object.keys(r.bySource)])) {
      if (!orderFiles.has(src)) continue;
      for (const c of columns) {
        const date = toISODate(sourceValue(r, src, c));
        if (date) { dates.push(date); break; }
      }
    }
    return !dates.length || dates.includes(r.orderDate) ? r : { ...r, orderDate: dates[0] };
  });
}
