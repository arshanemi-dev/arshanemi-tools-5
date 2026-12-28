// The Total row of a dashboard table (DetailsTable / OverviewTreeTable): one
// value per shown header over the rows given — the table's rows as filtered,
// every page, not just the one on screen. Per column:
//  - a number: the sum — an order-count column (All Orders, RTO…) counts an
//    order that is on two of the rows once (sharedOrders.js);
//  - a ratio formula (one that divides — Margin % = [Profit] / [Revenue] *
//    100, Avg Price = [Revenue] / [Units]): the formula again, over the
//    totals of the headers it reads — not the sum of every row's ratio;
//    — unless its main header's Sum / Avg button is set to Avg (P&L Per
//    Order (Dispatched)): then, like the main header, the average of the
//    rows. A formula that uses TOTAL() keeps the formula way;
//  - any other percentage: the average of the rows;
//  - text, ids, dates, day counts: nothing — a sum of those means nothing.
// A ratio whose inputs can't be totalled here (a header the rows don't
// carry, a built-in, a SUM / COUNT over the raw sheet rows) falls back to
// the sum / average. Pure — node-testable.
//
// A Tab / Overview Tab can set its own rule per header (`rules` — the tab's
// `totals`: { [headerId]: { mode, formula } }, Template Settings › Tab ›
// Total row): 'auto' (the above), 'sum', 'avg', 'min', 'max', 'count' (non-
// blank cells), 'none', or 'formula' — e.g. [Profit/Loss] / [Total Order]
// over the other headers' totals, or SUM([X]) / COUNT([Status], "RTO") over
// the table's rows.

import { refsIn, RESERVED_HEADER_ID_LIST } from '@/data/templateSchema';
import { aggregateCalls, evaluateFormulaTyped, formulaRefs, hasTotalRef } from './formula';
import { fmtHeaderCell, fmtTyped, NO_DATA } from './fmt';
import { cellTotal, datedHeaderNames } from './resolveTemplate';
import { GENERAL_GROUP_ID } from './headerGroups';
import { roundCalc, roundTotal } from './precision';
import { COMBINE_KEY, combineOf } from './combineMode';
import { sharedExcess } from './sharedOrders';

const NOT_TOTALLED = new Set(['text', 'alphanumeric', 'date']);
// A "Contribution" header (contribution.js — each row's % share of the
// Total; never one in the General category): with no rule of its own,
// its Total is the sum of the shares.
const CONTRIBUTION = /contribution/i;
const isShare = (h) => !!h?.groupId && h.groupId !== GENERAL_GROUP_ID && CONTRIBUTION.test(String(h.name || ''));
const nameKey = (s) => String(s ?? '').trim().toLowerCase();

// formula.js keeps its tokenizer per refNames array — hand it the same one
// for the same headers.
const NAMES = new WeakMap();
function refNamesFor(headers) {
  if (!NAMES.has(headers)) NAMES.set(headers, headers.map((h) => h.name));
  return NAMES.get(headers);
}

function numbersIn(rows, id) {
  const out = [];
  for (const r of rows) {
    const raw = cellTotal(r.cells?.[id]); // a cost shown per order: its orders' total
    if (raw === '' || raw == null || typeof raw === 'boolean') continue;
    const n = typeof raw === 'number' ? raw : Number(raw);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

// A cost shown per order (Product Cost, Min Payout — resolveTemplate
// perOrderCells): a row shows ONE order's value (158) and keeps its orders'
// total (158 × 7) beside it. Its Average is per order — the orders' total ÷
// how many orders — never the average of the rows' totals (that read 1466
// for a column of 158s). Min / Max are of the per-order values shown.
// null when no cell of the column is per order: the plain way then.
function perOrder(rows, id) {
  let sum = 0;
  let orders = 0;
  const shown = [];
  let any = false;
  for (const r of rows) {
    const cell = r.cells?.[id];
    if (!cell) continue;
    if (cell.orders !== undefined) any = true;
    const total = cellTotal(cell);
    if (total === '' || total == null || typeof total === 'boolean') continue;
    const n = typeof total === 'number' ? total : Number(total);
    if (!Number.isFinite(n)) continue;
    const count = Math.max(1, Number(cell.orders) || 0);
    sum += n;
    orders += count;
    const one = typeof cell.raw === 'number' ? cell.raw : Number(cell.raw);
    shown.push(Number.isFinite(one) ? one : n / count);
  }
  return any && orders ? { avg: roundCalc(sum / orders), shown } : null;
}

const isRatio = (h) => h.type === 'formula' && String(h.formula || '').includes('/') && !aggregateCalls(h.formula).length;

// `headers` = every header def of the template (what a ratio formula may
// read); `rows` = [{ cells: { [headerId]: { raw } } }]; `ids` = the header
// ids to total. → { [headerId]: { raw, display } } — raw '' = no total.
export const TOTAL_MODES = [
  { id: 'auto', label: 'Auto' },
  { id: 'sum', label: 'Sum' },
  { id: 'avg', label: 'Average' },
  { id: 'min', label: 'Min' },
  { id: 'max', label: 'Max' },
  { id: 'count', label: 'Count' },
  { id: 'none', label: 'None' },
  { id: 'formula', label: 'Formula' },
];

// `asAdded` = the rows added up as they are, an order on two rows counted on
// both: what TOTAL() and the Contribution columns divide by, so the rows'
// shares still come to 100%.
export function tableTotals(headers = [], rows = [], ids = [], rules = null, { asAdded = false } = {}) {
  const repeats = (id) => (asAdded ? 0 : sharedExcess(rows, id));
  const byId = new Map(headers.map((h) => [h.id, h]));
  const byName = new Map(headers.map((h) => [nameKey(h.name), h]));
  const dated = datedHeaderNames(headers);
  const memo = new Map();
  const visiting = new Set();

  // The Avg button set on the header itself, or — for a marketplace's own
  // header ("Meesho_P&L Per Order (Dispatched)") — on its main header.
  const setToAvg = (h) => {
    if (h[COMBINE_KEY]) return h[COMBINE_KEY] === 'avg';
    const main = byId.get(h.marketplaceLink?.headerId);
    return main?.[COMBINE_KEY] === 'avg';
  };

  const plain = (h, mode = combineOf(h)) => {
    const nums = numbersIn(rows, h.id);
    if (!nums.length) return '';
    const sum = nums.reduce((a, b) => a + b, 0);
    // Sum, or Avg — the header's own Sum / Avg buttons (a % is Avg unless set).
    if (mode === 'avg') return perOrder(rows, h.id)?.avg ?? roundCalc(sum / nums.length);
    return roundCalc(sum - repeats(h.id));
  };

  const ratio = (h) => {
    const scope = {};
    for (const ref of refsIn(h.formula)) {
      const dep = byName.get(nameKey(ref));
      const v = dep ? valueOf(dep) : '';
      if (v === '' || typeof v !== 'number') return undefined; // can't total an input → caller falls back
      scope[dep.name] = v;
    }
    const { value } = evaluateFormulaTyped(h.formula, scope, refNamesFor(headers));
    return typeof value === 'number' && Number.isFinite(value) ? roundCalc(value) : '';
  };

  // A tab's own rule for this header, if it set one (not 'auto').
  const ruleOf = (h) => {
    const r = rules?.[h.id];
    return r && r.mode && r.mode !== 'auto' ? r : null;
  };
  // SUM([X]) / COUNT([X], …) in a Total formula: X's cells down the table.
  const columnOf = (name) => {
    const h = byName.get(nameKey(name));
    return h ? rows.map((r) => r.cells?.[h.id]?.raw) : null;
  };
  const kinds = new Map(); // header id → 'date' | 'days' a Total formula came out as
  const byRule = (h, rule) => {
    if (rule.mode === 'none') return '';
    if (rule.mode === 'count') return rows.filter((r) => { const v = r.cells?.[h.id]?.raw; return v != null && String(v).trim() !== ''; }).length;
    if (rule.mode === 'formula') {
      const formula = String(rule.formula || '').trim();
      if (!formula) return '';
      const scope = {};
      for (const ref of formulaRefs(formula, refNamesFor(headers))) {
        const dep = byName.get(nameKey(ref));
        if (!dep || dep.id === h.id) continue;
        const v = visiting.has(dep.id) ? '' : valueOf(dep);
        if (v !== '') scope[dep.name] = v;
      }
      const { value, kind } = evaluateFormulaTyped(formula, scope, refNamesFor(headers), columnOf);
      if (kind === 'date' || kind === 'days') kinds.set(h.id, kind);
      return value === '' || value == null ? '' : typeof value === 'number' ? roundCalc(value) : value;
    }
    const nums = numbersIn(rows, h.id);
    if (!nums.length) return '';
    const per = rule.mode === 'sum' ? null : perOrder(rows, h.id);
    if (rule.mode === 'min') return roundCalc(Math.min(...(per?.shown.length ? per.shown : nums)));
    if (rule.mode === 'max') return roundCalc(Math.max(...(per?.shown.length ? per.shown : nums)));
    const sum = nums.reduce((a, b) => a + b, 0);
    if (rule.mode === 'avg') return per?.avg ?? roundCalc(sum / nums.length);
    return roundCalc(sum - repeats(h.id));
  };

  function valueOf(h) {
    if (memo.has(h.id)) return memo.get(h.id);
    const rule = ruleOf(h);
    if (rule) {
      visiting.add(h.id);
      const raw = byRule(h, rule);
      visiting.delete(h.id);
      memo.set(h.id, raw);
      return raw;
    }
    if (isShare(h)) {
      const nums = numbersIn(rows, h.id);
      const raw = nums.length ? roundCalc(nums.reduce((a, b) => a + b, 0)) : '';
      memo.set(h.id, raw);
      return raw;
    }
    let raw = '';
    const skip = NOT_TOTALLED.has(h.type) || h.primitive === 'sku' || RESERVED_HEADER_ID_LIST.includes(h.id) || dated.has(nameKey(h.name));
    if (!skip) {
      if (isRatio(h) && !hasTotalRef(h.formula) && setToAvg(h)) raw = plain(h, 'avg');
      else if (isRatio(h) && !visiting.has(h.id)) {
        visiting.add(h.id);
        raw = ratio(h);
        visiting.delete(h.id);
      } else raw = undefined;
      if (raw === undefined) raw = plain(h);
    }
    memo.set(h.id, raw);
    return raw;
  }

  const out = {};
  for (const id of ids) {
    const h = byId.get(id);
    if (!h) continue;
    // What the Total row shows: at most 2 digits after the point
    // (precision.js roundTotal). Worked out exactly first; `asAdded` callers
    // (TOTAL() in formulas, Contribution %) keep the exact value.
    const exact = valueOf(h);
    const raw = !asAdded && typeof exact === 'number' && Number.isFinite(exact) && !kinds.has(id) ? roundTotal(exact) : exact;
    const rule = ruleOf(h);
    const totalled = rule ? rule.mode !== 'none' : isShare(h) || !(NOT_TOTALLED.has(h.type) || h.primitive === 'sku' || RESERVED_HEADER_ID_LIST.includes(h.id) || dated.has(nameKey(h.name)));
    let display;
    if (raw === '') display = totalled ? NO_DATA : ''; // a column with a total but no data: "-", not 0
    else if (kinds.has(id)) display = fmtTyped(raw, kinds.get(id));
    else if (rule?.mode === 'count') display = String(raw);
    else if (!rule && isShare(h)) display = fmtHeaderCell({ ...h, type: 'number', format: 'pct' }, raw);
    else display = fmtHeaderCell(rule?.mode === 'formula' && typeof raw === 'number' && NOT_TOTALLED.has(h.type) ? { ...h, type: 'number' } : h, raw);
    out[id] = { raw, display };
  }
  return out;
}
