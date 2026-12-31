import { normHeader } from '@/data/platforms/canonical';

// Myntra changed its Payment file in November 2026: the same charge has
// another column name before and after (asked for on 2026-12-31 — with
// delivery_charges mapped in Template Settings, every file from before
// November was refused, and its shipping cost would have read blank).
// Either name is taken for the other: when a file is checked at upload
// (matchSlotHeaders.js) and when a mapped header is read (effectiveConfig.js).
// Pure — imports nothing from the other rules, so both can use it.
const PAIRS = [['Shipping_Fee', 'delivery_charges'], ['Logistics_Commission', 'total_convenience_commission']];
const TWIN = new Map(PAIRS.flatMap(([a, b]) => [[normHeader(a), b], [normHeader(b), a]]));
// Only in the files from November on, with no older name: may be missing.
const NEW_ONLY = new Set(['convenience_fee'].map(normHeader));
export const MYNTRA_COLUMNS_RULE = 'Myntra changed its Payment file in November 2026. Files from before have Shipping_Fee and Logistics_Commission; files from November on have delivery_charges and total_convenience_commission instead, for the same charges, and a new column convenience_fee. Both kinds of file are accepted, and the two names are read as one: a header linked in Template Settings to one of them also reads the other, so one link covers every month. If both names are linked, each link reads only its own column, so nothing is counted twice.';

// The lines of a Myntra Payment sheet that belong to no order (Order_Type
// NOD): an amount, and no order number. [] for any other sheet.
export function myntraNodLines(headerRow, lines, orderColumn) {
  if (!['NEFT_Ref', 'Settled_Amount', 'seller_order_id'].every((c) => headerRow.includes(c))) return [];
  const blank = (v) => v == null || String(v).trim() === '';
  return lines.filter((l) => blank(l.seller_order_id) && (!orderColumn || blank(l[orderColumn])) && Number(String(l.Settled_Amount ?? '').replace(/,/g, '')));
}

// Is a mapped column that the file lacks there under its other name? Only for
// a Myntra Payment file. `have` = the file's column names, normHeader'd.
export function myntraColumnKnown(column, have) {
  if (!have.has(normHeader('NEFT_Ref')) || !have.has(normHeader('Settled_Amount'))) return false;
  const name = normHeader(column);
  return have.has(normHeader(TWIN.get(name) || '\u0000')) || NEW_ONLY.has(name);
}

// A Myntra file slot's mappings, each paired column's other name after it. A
// name that has a mapping of its own is not added again.
export function withMyntraColumnNames(mappings) {
  const list = Array.isArray(mappings) ? mappings : [];
  const mapped = new Set(list.map((m) => normHeader(m?.sheetHeader)));
  const more = list.filter((m) => TWIN.has(normHeader(m?.sheetHeader)) && !mapped.has(normHeader(TWIN.get(normHeader(m.sheetHeader)))));
  return more.length ? [...list, ...more.map((m) => ({ ...m, sheetHeader: TWIN.get(normHeader(m.sheetHeader)) }))] : list;
}
