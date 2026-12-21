import { evaluateFormulaTyped } from './formula';

// An order on more than one row of a table — two sizes of its SKU, or two
// accounts — is counted by each of those rows (COUNTUNIQUE([Order-Id]) counts
// it once per ROW), so adding the rows up counted it twice: the Total row said
// 2938 All Orders where the Title Card, which counts an order once per SKU,
// said 2875. Here every cell of an order-count column lists the orders it
// shares with another row — `cell.shared` = [key, weight, key, weight…], keys
// being plain numbers that mean something within that one table — and the Total
// row (tableTotals.js) takes the repeats off, over whichever rows it is adding
// up. The rows' own numbers don't change. Pure.
//
// An order-count header:
//  - counts orders itself: COUNTUNIQUE([Order-Id], …conditions), with or
//    without the IF(COUNT([Account Name], "Meesho*") > 0, …, 1/0) around it;
//  - only adds / subtracts such headers: [All Orders]-[Cancelled];
//  - is mapped from such marketplace headers (All Orders ← Meesho_All Orders…).

const nameKey = (s) => String(s ?? '').trim().toLowerCase();
const COUNT_RE = /^\s*=?\s*(?:IF\(\s*COUNT\(\s*\[Account Name\][^()]*\)\s*>\s*0\s*,\s*COUNTUNIQUE\(\s*\[([^\]]+)\][^()]*\)\s*,\s*1\s*\/\s*0\s*\)|COUNTUNIQUE\(\s*\[([^\]]+)\][^()]*\))\s*$/i;
const PLUS_MINUS_RE = /^\s*=?\s*[+-]?\s*\[[^\]]+\](?:\s*[+-]\s*\[[^\]]+\])*\s*$/;
const TERM_RE = /([+-]?)\s*\[([^\]]+)\]/g;

// headers → (header) → Map(counting header → its weight), empty for any other.
function orderCountTerms(headers, orderIdHeader) {
  const byId = new Map(headers.map((h) => [h.id, h]));
  const byName = new Map(headers.map((h) => [nameKey(h.name), h]));
  const memo = new Map();
  const NONE = new Map();
  const termsOf = (h) => {
    if (!h) return NONE;
    if (memo.has(h.id)) return memo.get(h.id);
    memo.set(h.id, NONE); // a header reading itself
    const parts = []; // [header, weight]
    if (h.type === 'formula') {
      const formula = String(h.formula || '');
      const m = COUNT_RE.exec(formula);
      if (m) {
        const out = nameKey(m[1] ?? m[2]) === nameKey(orderIdHeader.name) ? new Map([[h, 1]]) : NONE;
        memo.set(h.id, out);
        return out;
      }
      if (PLUS_MINUS_RE.test(formula)) for (const t of formula.matchAll(TERM_RE)) parts.push([byName.get(nameKey(t[2])), t[1] === '-' ? -1 : 1]);
    } else if (h.type === 'number' && !h.primitive && !h.fixedKey) {
      const ids = new Set([...(h.fromHeaders || []), ...Object.values(h.fromHeadersByMarketplace || {}).flat()]);
      for (const id of ids) parts.push([byId.get(id), 1]);
    }
    const out = new Map();
    for (const [dep, weight] of parts) for (const [counter, w] of termsOf(dep)) out.set(counter, (out.get(counter) || 0) + w * weight);
    memo.set(h.id, out);
    return out;
  };
  return termsOf;
}

// `list` = the table's top rows, [{ cells, rows }] (rows = the sheet rows
// behind it); `shown` = the headers with cells; `columnsOf(rows)` = the
// column reader a formula's COUNTUNIQUE reads those rows with.
export function markSharedOrders(list, { headers, shown, orderIdHeader, readRow, refNames, columnsOf }) {
  if (!orderIdHeader || list.length < 2) return;
  const termsOf = orderCountTerms(headers, orderIdHeader);
  const columns = shown.map((h) => [h.id, termsOf(h)]).filter(([, terms]) => terms.size);
  if (!columns.length) return;

  // SKU + order (what the Title Cards count once) → its rows, per table row.
  const orders = new Map();
  list.forEach(({ rows }, at) => {
    for (const r of rows) {
      const id = nameKey(readRow(orderIdHeader, r));
      if (!id) continue;
      const key = `${r.sku ?? ''}\u0000${id}`;
      if (!orders.has(key)) orders.set(key, new Map());
      const places = orders.get(key);
      if (places.has(at)) places.get(at).push(r); else places.set(at, [r]);
    }
  });

  const counters = [...new Set(columns.flatMap(([, terms]) => [...terms.keys()]))];
  const numberOf = new Map(counters.map((h, i) => [h, i]));
  let base = 0;
  for (const places of orders.values()) {
    if (places.size < 2) continue;
    base += counters.length;
    for (const [at, rows] of places) {
      const read = columnsOf(rows);
      const counted = new Set(counters.filter((h) => Number(evaluateFormulaTyped(h.formula, {}, refNames, read).value) > 0));
      for (const [id, terms] of columns) {
        const cell = list[at].cells[id];
        if (!cell) continue;
        for (const [h, weight] of terms) if (weight && counted.has(h)) (cell.shared ??= []).push(base + numberOf.get(h), weight);
      }
    }
  }
}

// What adding up these rows' cells in one column counts too many times.
export function sharedExcess(rows, id) {
  const seen = new Set();
  let excess = 0;
  for (const r of rows) {
    const shared = r.cells?.[id]?.shared;
    if (!shared) continue;
    for (let i = 0; i < shared.length; i += 2) {
      if (seen.has(shared[i])) excess += shared[i + 1]; else seen.add(shared[i]);
    }
  }
  return excess;
}
