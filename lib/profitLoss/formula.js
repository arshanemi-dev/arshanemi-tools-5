// Evaluator for template formulas (Header / Title Card / Graph Data "Formula"
// type). Ported from tools-4 components/listing/formula.js — same
// recursive-descent parser (+ - * / ^, parens, the word "power" as ^, a
// trailing % as per cent — the parser itself lives in ./formulaParse.js),
// NEVER eval()/Function(). Adapted so `scope` is a flat { [name]: value } map
// instead of a row + headers pair: a reference [Total Order] resolves to
// scope['Total Order'] directly.
//
// Two auto-detected modes per call:
//  - Arithmetic, when every [ref] resolves to a number — "[MRP] * 1.5".
//  - Text join, when at least one [ref] resolves to non-numeric text —
//    "[Brand]-[Sku Name]" concatenates; operators/numbers become literal text.
//
// Plus two aggregate operators, SUM([Header]) / COUNT([Header]), resolved
// against an optional `rows` context (the rows of the current group) before
// the rest of the formula is parsed — see applyAggregateFns. COUNT also
// takes a value filter: COUNT([Status], "Delivered").
//
// Dates: a [ref] to a Date header (the caller says which, via `kindOf`) and
// TODAY() are dates, and arithmetic on them is date arithmetic — see "typed
// operands" below: [Settlement Date] - [Order Date] is a number of days,
// TODAY() - [Order Date] is how many days ago, [Order Date] + 7 is a date.
//
// TOTAL([Header]) is that header's value on the table's TOTAL row — see
// TOTAL_RE below: "[Profit] / TOTAL([Profit]) * 100" is each row's share.
//
// Returns a number (2dp, arithmetic), a string (text-join), or '' when
// unresolvable (missing / blank ref, or malformed syntax) — never throws.
// evaluateFormulaTyped also says what the value is ('number' | 'days' |
// 'date' — a timestamp — | 'text'), so a caller can show "3 days" or a date.

import { parseDateTime, startOfToday } from './dates';
import { parse } from './formulaParse';
import { parseNumberish } from '@/data/platforms/canonical';
import { roundCalc } from './precision';

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const refLabels = (refNames) => [...new Set((refNames || []).map((n) => String(n).trim()).filter(Boolean))];

// Everything worked out from one list of names: the labels, how each reads
// whatever its capitals, the tokenizer's regex, and the tokens of every
// formula already read against it. Kept per list — the array itself is the
// key — because resolveTemplate evaluates the same few formulas for every
// row group, always with the same list: escaping and joining every header
// name into that regex once per evaluation (as this used to) was a large
// part of what a dashboard update cost. Gone with the array; a list that was
// changed in place since is noticed by its length and read again.
const NO_NAMES = [];
const KNOWN = new WeakMap();
const MAX_TOKENIZED = 500; // formulas remembered per list — a SUM / COUNT folded in makes a new text per group
function namesOf(refNames) {
  const list = refNames || NO_NAMES;
  let known = KNOWN.get(list);
  if (!known || known.length !== list.length) {
    const labels = refLabels(list);
    const lower = new Map();
    for (const label of labels) {
      const key = label.toLowerCase();
      if (!lower.has(key)) lower.set(key, label);
    }
    known = { length: list.length, labels, exact: new Set(labels), lower, regex: null, tokens: new Map(), refs: new Map() };
    KNOWN.set(list, known);
  }
  return known;
}

// A number literal: "1,000" / "1,00,000" (thousands or lakh grouping — the
// last group is always three digits, so "12,50" is NOT read as 1250), "1299",
// "12.5" or ".5". The leading-dot form used to lose its dot (".5" became 5).
const NUMBER = '\\d{1,3}(?:,\\d{2,3})*,\\d{3}(?:\\.\\d+)?|\\d+(?:\\.\\d+)?|\\.\\d+';

// What a typed operator means: a phone / Word keyboard turns "-" into "–" or
// "−" and offers "×" / "÷", which the tokenizer used to drop without a word.
const OPERATOR = { '×': '*', '÷': '/', '−': '-', '–': '-' };

// Longest-label-first alternation so "[Row Count]" wins over a stray "Row".
// Exported for code that has to find a formula's references exactly as the
// tokenizer does (headerUsage.js renames them).
export function labelPattern(names) {
  const escaped = refLabels(names).sort((a, b) => b.length - a.length).map(escapeRegex);
  return escaped.length ? escaped.join('|') : '[^\\s\\S]';
}

// TODAY() is tried before any label (it can only be the function); the bare
// word "today" only after them, so a header that starts with "Today" still
// reads as that header.
// The calculation functions (formulaParse.js MATH_FNS) — read before any
// label, and only when an opening bracket follows ("ROUND(", "IF ("), so a
// header that merely starts with one of the words still reads as itself.
export const MATH_FNS = ['IF', 'ROUND', 'ABS', 'CEIL', 'FLOOR', 'SQRT'];
// A header named only a number ("1") is named in brackets — [1] — never as a
// bare word: a bare 1 is the number 1. Without this, a header called "1"
// turned every 1 in a formula into that header's (blank) value — "5 - 1",
// "1/0", and a COUNT / SUM that came to exactly 1 — and the formula went blank.
const NUMBER_ONLY = new RegExp(`^\\s*(?:${'\\d{1,3}(?:,\\d{2,3})*,\\d{3}(?:\\.\\d+)?|\\d+(?:\\.\\d+)?|\\.\\d+'})\\s*$`);
function buildTokenRegex(labels) {
  const group = labelPattern(labels);
  const bare = labelPattern(labels.filter((l) => !NUMBER_ONLY.test(l)));
  return new RegExp(`(\\btoday\\s*\\(\\s*\\))|\\b(${MATH_FNS.join('|')})\\s*\\(|\\[(${group})\\]|(${bare})|(${NUMBER})|(power)|(<=|>=|<>|!=|==|=|<|>|≤|≥|≠)|([+\\-*/^()%×÷−–,])|(\\btoday\\b)`, 'gi');
}
// "==" / "!=" / "≤"… as the parser spells them.
const COMPARE = { '==': '=', '!=': '<>', '≠': '<>', '≤': '<=', '≥': '>=' };

// Labels match case-insensitively (the regex is /i), so "[mrp]" has to
// resolve to the header as it's actually named — scope keys are exact.
// `known` = namesOf(refNames).
function canonicalRef(name, known) {
  if (known.exact.has(name)) return name;
  return known.lower.get(name.toLowerCase()) ?? name;
}

// → the formula's tokens. Remembered per list of names and shared between
// calls, so they are read-only: nothing downstream changes a token.
function tokenize(formula, known) {
  const seen = known.tokens.get(formula);
  if (seen) return seen;
  known.regex ||= buildTokenRegex(known.labels);
  const re = known.regex;
  const tokens = [];
  let m;
  re.lastIndex = 0;
  while ((m = re.exec(formula))) {
    if (m[1] !== undefined || m[9] !== undefined) tokens.push({ type: 'today', raw: m[0] });
    else if (m[2] !== undefined) tokens.push({ type: 'func', name: m[2].toUpperCase(), raw: m[0] });
    else if (m[3] !== undefined) tokens.push({ type: 'ref', name: canonicalRef(m[3].trim(), known), raw: m[0] });
    else if (m[4] !== undefined) tokens.push({ type: 'ref', name: canonicalRef(m[4].trim(), known), raw: m[0] });
    else if (m[5] !== undefined) tokens.push({ type: 'num', value: parseFloat(m[5].replace(/,/g, '')), raw: m[5] });
    else if (m[6] !== undefined) tokens.push({ type: 'op', value: '^', raw: m[6] });
    else if (m[7] !== undefined) tokens.push({ type: 'op', value: COMPARE[m[7]] || m[7], raw: m[7] });
    else if (m[8] === '(') tokens.push({ type: 'lparen', raw: '(' });
    else if (m[8] === ')') tokens.push({ type: 'rparen', raw: ')' });
    else if (m[8] === ',') tokens.push({ type: 'comma', raw: ',' });
    else if (m[8] !== undefined) tokens.push({ type: 'op', value: OPERATOR[m[8]] || m[8], raw: m[8] });
  }
  if (known.tokens.size >= MAX_TOKENIZED) known.tokens.clear();
  known.tokens.set(formula, tokens);
  return tokens;
}

// "1,299.00" / "₹ 1,234" / "Rs. 50" / "24%" / "(150.00)" (accounting
// negative) / "−45" (unicode minus) → a number; anything else → NaN.
// The WHOLE value has to be a number — parseFloat used to read just the
// leading digits, so a SKU like "1704002-02-Messi-NBLA%%" counted as the
// number 1704002 and a formula showing it cut the rest off.
function toNumber(raw) {
  return parseNumberish(raw);
}

// TOTAL([X]) — X's value on the TOTAL row of the table the formula is
// shown in (tableTotals.js: the tab's Total rule for X, else Auto). The
// evaluator takes those totals as `opts.totals` ({ [name]: value }) — the
// dashboard tables hand them over (totalRefs.js). Where there is no table
// (a Title Card, a Graph, the Total row itself, the builder's preview) X's
// own value in scope stands in: there it already IS the whole table's value.
// Swapped for its number before anything else is read, so it works anywhere
// a number does — inside SUM's surroundings, IF(), ROUND()…
export const TOTAL_RE = /\bTOTAL\s*\(\s*\[([^[\]]+)\]\s*\)/gi;
const HAS_TOTAL = /\bTOTAL\s*\(/i;
export const hasTotalRef = (formula) => HAS_TOTAL.test(String(formula || ''));
// The headers a formula's TOTAL() calls name, as typed.
export const totalRefNames = (formula) => [...String(formula || '').matchAll(TOTAL_RE)].map((m) => m[1].trim());

// → the formula with every TOTAL([X]) as its number in brackets, or null
// when one of them has no number (the formula then shows nothing).
function applyTotals(formula, scope, totals, known) {
  if (!HAS_TOTAL.test(formula)) return formula;
  let missing = false;
  const out = formula.replace(TOTAL_RE, (match, refName) => {
    const name = canonicalRef(refName.trim(), known);
    const raw = totals && Object.prototype.hasOwnProperty.call(totals, name) ? totals[name] : scope[name];
    const n = raw === '' || raw == null ? NaN : toNumber(raw);
    if (Number.isNaN(n)) { missing = true; return '0'; }
    return `(${n})`;
  });
  return missing ? null : out;
}

// The aggregate operators — they reduce a column across every row of the
// current group instead of reading a single value:
//   SUM([X])  AVG([X])  MIN([X])  MAX([X])   X's numbers: total / average /
//                                            smallest / largest
//   COUNT([X])                               rows where X has a value
//   COUNTUNIQUE([X])                         how many different X values —
//                                            COUNTUNIQUE([Order-Id]) counts an
//                                            order on 2 rows once
//   VALUE([X])                               X's value itself — text too;
//                                            several different ones read
//                                            "first +N more"
// Each can take a condition — only the rows where another header has one of
// the listed values:
//   SUM([Settlement], [Status], "Delivered")         ← SUMIF
//   COUNT([Order-Id], [Status], "RTO", "Return")
//   VALUE([Return Reason], [Status], "Return")
//   SUM([Price], [Transaction-Id], "=", [Status], "Delivered")   ← SUMIFS:
//                       every condition must hold; "=" = blank, "<>" = has one
// and COUNT's short form filters X itself: COUNT([Status], "Delivered") —
// that's what turns one Status column into a Delivered / RTO / Cancelled
// count each (see filterMatcher for how a value compares).
//
// `rows` is where the columns come from:
//  - an array of flat { [name]: value } scopes, one per row; or
//  - a `(name) => values[] | null` reader (sheetColumns.js rawColumnReader:
//    the raw sheet rows behind the group) — null = "not a column I hold";
//  - neither / null from the reader → this scope's own single value.
// Resolved as a string-substitution pass BEFORE tokenizing, so the result
// folds into the surrounding arithmetic like any other number —
// "SUM([MRP]) * 1.1" and "COUNT([Status], "RTO") / COUNT([Status]) * 100"
// both work. A VALUE that is text only works as the whole formula.
const QUOTED = '"[^"]*"|\'[^\']*\'|“[^”]*”|‘[^’]*’'; // typed, or pasted from Word / a phone
const BARE = '[^,()"\'“”‘’]+';
export const AGG_FNS = ['SUM', 'COUNTUNIQUE', 'COUNT', 'AVG', 'MIN', 'MAX', 'VALUE'];
export const AGG_FN_RE = new RegExp(`\\b(${AGG_FNS.join('|')})\\s*\\(\\s*\\[([^[\\]]+)\\]\\s*((?:,\\s*(?:${QUOTED}|${BARE})\\s*)*)\\)`, 'gi');
const FILTER_ARG_RE = new RegExp(`,\\s*(${QUOTED}|${BARE})`, 'g');
const HAS_AGG_FN = new RegExp(`\\b(?:${AGG_FNS.join('|')})\\s*\\(`, 'i');
const BRACKETED = /^\[([^[\]]+)\]$/;

// `, "Delivered", "Shipped"` → ['Delivered', 'Shipped'] (blank ones dropped).
function filterValues(argText) {
  const out = [];
  for (const m of String(argText || '').matchAll(FILTER_ARG_RE)) {
    const raw = m[1].trim();
    const value = (/^["'“‘]/.test(raw) ? raw.slice(1, -1) : raw).trim();
    if (value) out.push(value);
  }
  return out;
}

// A call's arguments after its first [X] → { where, values, more }: `where`
// = the condition header (a [bracketed] first argument), else null — COUNT's
// short form, which filters X itself. `more` = every further condition, one
// per [bracketed] argument with the values after it — a row is kept only
// when it meets them all (like SUMIFS): SUM([X], [Y], "A", [Z], "B").
function callArgs(argText) {
  const args = filterValues(argText);
  const lead = [];
  const conds = [];
  for (const a of args) {
    const m = BRACKETED.exec(a);
    if (m) conds.push({ where: m[1].trim(), values: [] });
    else if (conds.length) conds[conds.length - 1].values.push(a);
    else lead.push(a);
  }
  if (!conds.length) return { where: null, values: lead, more: [] };
  if (lead.length) return { where: null, values: lead, more: conds }; // COUNT([X], "A", [Y], "B")
  return { where: conds[0].where, values: conds[0].values, more: conds.slice(1) };
}

// How a filter compares a cell to what was typed: capital letters,
// extra spaces and a _ or - between words don't matter ("ready to ship" is
// "READY_TO_SHIP"), numbers compare as numbers ("1" is "1.0"), and * stands
// for any text ("*return*" = contains "return"). Otherwise it's the whole
// value — "Return" does not count "Customer Return". Two values say
// something about the cell itself: "=" keeps a blank one, "<>" any with a
// value — COUNT([Order-Id], [Transaction-Id], "=") counts unpaid orders —
// and "<>A" any value but A: SUM([X], [Sale], "<>0").
export const BLANK_FILTER = '=';
export const FILLED_FILTER = '<>';
const filterKeyOf = (v) => String(v ?? '').toLowerCase().replace(/([a-z0-9])[\s_-]+(?=[a-z0-9])/g, '$1 ').replace(/\s+/g, ' ').trim();
// Every cell a condition looks at goes through this — and cells repeat
// (a few status words over thousands of rows), so each text is read once.
const FILTER_KEYS = new Map();
const filterKey = (v) => {
  if (v == null || v === '') return '';
  if (typeof v === 'number') return filterKeyOf(v);
  let key = FILTER_KEYS.get(v);
  if (key === undefined) {
    if (FILTER_KEYS.size >= 20000) FILTER_KEYS.clear();
    key = filterKeyOf(v);
    FILTER_KEYS.set(v, key);
  }
  return key;
};
const plainNumber = (key) => (/^-?\d+(?:\.\d+)?$/.test(key) ? Number(key) : null);

function filterMatcher(values) {
  const exact = new Set();
  const numbers = new Set();
  const patterns = [];
  let blank = false;
  let filled = false;
  const not = []; // "<>A": a cell with a value that isn't A
  for (const v of values) {
    const typed = String(v ?? '').trim();
    if (typed === BLANK_FILTER) { blank = true; continue; }
    if (typed === FILLED_FILTER) { filled = true; continue; }
    if (typed.startsWith(FILLED_FILTER)) { not.push(typed.slice(FILLED_FILTER.length)); continue; }
    const key = filterKey(v);
    if (!key) continue;
    if (key.includes('*')) { patterns.push(new RegExp(`^${key.split('*').map(escapeRegex).join('.*')}$`)); continue; }
    exact.add(key);
    if (plainNumber(key) != null) numbers.add(plainNumber(key));
  }
  const isNot = not.length ? filterMatcher(not) : null;
  return (cell) => {
    const key = filterKey(cell);
    if (!key) return blank;
    if (filled) return true;
    if (isNot && !isNot(cell)) return true;
    return exact.has(key) || (numbers.size > 0 && numbers.has(plainNumber(key))) || patterns.some((re) => re.test(key));
  };
}

// A formula's filter is re-read for every row group it's evaluated against —
// keep the handful of matchers a template actually uses.
const matcherCache = new Map();
function matcherFor(values) {
  const key = JSON.stringify(values);
  if (!matcherCache.has(key)) {
    if (matcherCache.size > 200) matcherCache.clear();
    matcherCache.set(key, values.length ? filterMatcher(values) : null);
  }
  return matcherCache.get(key);
}

const notBlank = (v) => v != null && String(v).trim() !== '';

function columnValues(name, scope, rows) {
  const fromRows = typeof rows === 'function' ? rows(name) : Array.isArray(rows) ? rows.map((r) => r[name]) : null;
  return Array.isArray(fromRows) ? fromRows : [scope[name]];
}

// X's values on the rows the condition keeps. The two columns line up row
// by row; one that is a single value (a computed header, not a sheet
// column) stands for every row. Columns of two different lengths can't be
// lined up — nothing is kept.
// `conditions` = [{ column, matches }] — a row is kept when every one matches.
function keptValues(values, conditions) {
  if (!conditions.length) return values;
  const n = Math.max(values.length, ...conditions.map((c) => c.column.length));
  if (values.length !== n && values.length !== 1) return [];
  if (conditions.some((c) => c.column.length !== n && c.column.length !== 1)) return [];
  const out = [];
  for (let i = 0; i < n; i += 1) {
    if (conditions.every((c) => c.matches(c.column.length === 1 ? c.column[0] : c.column[i]))) out.push(values.length === 1 ? values[0] : values[i]);
  }
  return out;
}


// One call → its result: a number, or (VALUE) the value itself; '' = none.
function aggregateValue(fn, values) {
  if (fn === 'COUNT') return values.filter(notBlank).length;
  if (fn === 'COUNTUNIQUE') return new Set(values.filter(notBlank).map((v) => String(v).trim().toLowerCase())).size;
  if (fn === 'VALUE') {
    const distinct = [...new Set(values.filter(notBlank).map((v) => (typeof v === 'number' ? v : String(v).trim())))];
    if (!distinct.length) return '';
    return distinct.length === 1 ? distinct[0] : distinct.join(', '); // every value — never "first +N more"
  }
  const nums = values.map(toNumber).filter((n) => !Number.isNaN(n));
  if (fn === 'SUM') return roundCalc(nums.reduce((a, b) => a + b, 0));
  if (!nums.length) return '';
  if (fn === 'AVG') return roundCalc(nums.reduce((a, b) => a + b, 0) / nums.length);
  return roundCalc(fn === 'MIN' ? Math.min(...nums) : Math.max(...nums));
}

// Every aggregate call in a formula's text, read once and kept: where it
// sits, its function, its column and its conditions with their matchers.
// A formula is worked out for every row group (thousands of SKUs, Overview
// lines, sheet rows) — reading its calls and building their filters again
// each time was a large part of a tab's time. → [{ index, length, match,
// upper, ref, self, conditions: [{ where, matches }] }] (shared — read only).
const PARSED_CALLS = new Map();
const MAX_PARSED = 2000;
function callsOf(text) {
  let calls = PARSED_CALLS.get(text);
  if (calls) return calls;
  calls = [];
  if (HAS_AGG_FN.test(text)) {
    for (const m of text.matchAll(AGG_FN_RE)) {
      const upper = m[1].toUpperCase();
      const { where, values: filter, more } = callArgs(m[3]);
      // Only COUNT filters its own column; another call with a filter but no
      // [condition header] is left as typed (it shows nothing).
      const bad = !where && filter.length > 0 && upper !== 'COUNT' && upper !== 'COUNTUNIQUE';
      calls.push({
        index: m.index,
        length: m[0].length,
        match: m[0],
        upper,
        ref: m[2].trim(),
        bad,
        self: !where && filter.length ? matcherFor(filter) : null,
        // No values → wherever the condition header has one.
        conditions: (where ? [{ where, values: filter }, ...more] : more)
          .map((c) => ({ where: c.where, matches: c.values.length ? matcherFor(c.values) : notBlank })),
      });
    }
  }
  if (PARSED_CALLS.size >= MAX_PARSED) PARSED_CALLS.clear();
  PARSED_CALLS.set(text, calls);
  return calls;
}

function runCall(call, scope, rows, known) {
  if (call.bad) return undefined;
  const values = columnValues(canonicalRef(call.ref, known), scope, rows);
  const conditions = call.self ? [{ column: values, matches: call.self }] : [];
  for (const c of call.conditions) conditions.push({ column: columnValues(canonicalRef(c.where, known), scope, rows), matches: c.matches });
  return aggregateValue(call.upper, keptValues(values, conditions));
}

function applyAggregateFns(formula, scope, rows, known) {
  if (!formula) return formula;
  const calls = callsOf(formula);
  if (!calls.length) return formula;
  let out = '';
  let at = 0;
  for (const call of calls) {
    const value = runCall(call, scope, rows, known);
    out += formula.slice(at, call.index) + (value === undefined ? call.match : value === '' ? '' : String(value));
    at = call.index + call.length;
  }
  return out + formula.slice(at);
}

// The formula is nothing but one call — VALUE([X], …) above all, whose text
// can't go through the arithmetic — → that call's own result, else null.
function wholeCall(formula, scope, rows, known) {
  const text = String(formula).trim();
  const calls = callsOf(text);
  if (calls.length !== 1 || calls[0].index !== 0 || calls[0].length !== text.length) return null;
  const out = runCall(calls[0], scope, rows, known);
  return out === undefined ? null : out;
}

// Every aggregate call in a formula → [{ fn, name, where, values, more }]
// (`where` = its condition header or null; `values` = the filter, [] when
// it takes every row; `more` = its further conditions, [{ where, values }]). For the builder: describing a formula in words, and giving the
// live preview's demo rows those values.
export function aggregateCalls(formula) {
  const out = [];
  for (const m of String(formula || '').matchAll(AGG_FN_RE)) {
    out.push({ fn: m[1].toUpperCase(), name: m[2].trim(), ...callArgs(m[3]) });
  }
  return out;
}

// One call in plain words — what the formula builder shows under the
// formula. “A”, “B” or “C” for the values.
const quoted = (values) => {
  const q = values.map((v) => `“${v}”`);
  return q.length > 1 ? `${q.slice(0, -1).join(', ')} or ${q[q.length - 1]}` : q[0] || '';
};
const conditionText = (where, values) => {
  const nots = values.filter((v) => v.startsWith(FILLED_FILTER) && v !== FILLED_FILTER).map((v) => v.slice(FILLED_FILTER.length));
  const words = values.filter((v) => v !== BLANK_FILTER && !v.startsWith(FILLED_FILTER));
  const parts = [
    ...(values.includes(BLANK_FILTER) ? ['blank'] : []),
    ...(words.length ? [quoted(words)] : []),
    ...(nots.length ? [`not ${quoted(nots).replace(' or ', ' nor ')}`] : []),
  ];
  if (!parts.length || values.includes(FILLED_FILTER)) return `${where} has a value`;
  return `${where} is ${parts.join(' or ')}`;
};
export function describeCall({ fn, name, where, values, more = [] }) {
  const also = more.map((c) => ` and ${conditionText(c.where, c.values)}`).join('');
  const cond = where
    ? ` — only rows where ${conditionText(where, values)}${also}`
    : more.length ? ` — only rows where${also.replace(/^ and/, '')}` : ' across the group';
  switch (fn) {
    case 'SUM': return `Adds up ${name}${cond}.`;
    case 'AVG': return `Average of ${name}${cond}.`;
    case 'MIN': return `Smallest ${name}${cond}.`;
    case 'MAX': return `Largest ${name}${cond}.`;
    case 'VALUE': return `Takes the ${name} value${cond} (one value, or every distinct one when they differ).`;
    case 'COUNTUNIQUE':
      if (where || more.length) return `Counts the different ${name} values${cond}.`;
      return values.length ? `Counts the different ${name} values where ${conditionText(name, values)}.` : `Counts the different ${name} values across the group (one order on 2 rows is 1).`;
    case 'COUNT':
      if (where) return `Counts rows that have ${name}${cond}.`;
      if (values.length) return `Counts rows where ${conditionText(name, values)}${also}.`;
      return `Counts rows that have ${name}${more.length ? cond : ' across the group'}.`;
    default: return '';
  }
}

// Every name a formula may read from its scope when it is evaluated: its
// [refs] and bare-word refs, and what its aggregate calls name (the column
// and the condition header). Read with the same tokenizer the evaluator
// uses, so nothing it would look up is missed (it may list a name the
// evaluator ends up not needing — never the other way round). For
// resolveTemplate, which works out only the headers a graph or an Overview
// tab shows plus whatever those depend on.
export function formulaRefs(formula, refNames = []) {
  const text = formula == null ? '' : String(formula).trim();
  if (!text) return [];
  const known = namesOf(refNames);
  // Asked for again and again (every row of every group reads its formula
  // headers' names) — worked out once per formula and list of names. The
  // list handed back is shared: read it, never change it.
  const seen = known.refs.get(text);
  if (seen) return seen;
  const out = readRefs(text, known);
  if (known.refs.size >= MAX_TOKENIZED) known.refs.clear();
  known.refs.set(text, out);
  return out;
}
function readRefs(text, known) {
  const names = new Set();
  const rest = text.replace(TOTAL_RE, (match, refName) => {
    names.add(canonicalRef(refName.trim(), known));
    return ' 0 ';
  }).replace(AGG_FN_RE, (match, fn, refName, argText) => {
    names.add(canonicalRef(refName.trim(), known));
    const { where, more } = callArgs(argText);
    if (where) names.add(canonicalRef(where, known));
    for (const c of more) names.add(canonicalRef(c.where, known));
    return ' 0 ';
  });
  for (const t of tokenize(rest, known)) if (t.type === 'ref') names.add(t.name);
  return [...names];
}

// The text of an aggregate call — the one place that knows how one is
// written. Quotes and brackets can't be part of a value (they delimit it,
// and a [bracket] would read as a header reference), so they're dropped.
// `where` = the condition header (null → COUNT's short form, filtering
// `name` itself).
export function aggregateCall(fn, name, where = null, values = []) {
  const clean = values.map((v) => String(v).replace(/["“”[\]]/g, '').trim()).filter(Boolean);
  const cond = where ? `, [${where}]` : '';
  return `${fn}([${name}]${cond}${clean.map((v) => `, "${v}"`).join('')})`;
}

// Resolve one bracket's inner content: a direct scope hit, else an arithmetic
// sub-expression over scope refs.
function resolveInner(inner, scope, known) {
  const key = canonicalRef(inner.trim(), known);
  if (Object.prototype.hasOwnProperty.call(scope, key)) {
    const raw = scope[key];
    if (raw == null || String(raw).trim() === '') return null;
    return raw;
  }
  try {
    const tokens = tokenize(inner, known);
    const resolved = [];
    for (const t of tokens) {
      if (t.type !== 'ref') { resolved.push(t); continue; }
      if (!Object.prototype.hasOwnProperty.call(scope, t.name)) return null;
      const n = toNumber(scope[t.name]);
      if (Number.isNaN(n)) return null;
      resolved.push({ type: 'num', value: n });
    }
    const out = parse(resolved).v;
    return Number.isFinite(out) ? roundCalc(out) : null;
  } catch {
    return null;
  }
}

const NOTHING = { value: '', kind: '' };
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

// The evaluator. `kindOf(name)` (optional) says what a [ref] holds when it
// isn't a plain value: 'date' (a Date header, or a formula that came out as
// one — its scope value is a timestamp) or 'days'. `now` is "today" for
// TODAY() (tests pin it). `totals` = the TOTAL row's values by header name,
// for TOTAL([X]) (see TOTAL_RE). → { value, kind }, kind = 'number' |
// 'days' | 'date' | 'text' | '' (no answer).
export function evaluateFormulaTyped(formula, scope = {}, refNames = [], rows = null, { kindOf = null, now, totals = null } = {}) {
  if (formula == null || !String(formula).trim()) return NOTHING;
  const known = namesOf(refNames);
  // A spreadsheet-style leading "=" ("=[Sku Name]") is just how people type a
  // formula — it isn't part of it.
  const typed = applyTotals(String(formula).trim().replace(/^=\s*/, ''), scope, totals, known);
  if (typed == null) return NOTHING;
  // Just one call — SUM / COUNT / … / VALUE([X], [Cond], "v") — is its own
  // result: VALUE's text stays text instead of going through the arithmetic.
  const whole = wholeCall(typed, scope, rows, known);
  if (whole !== null) return whole === '' ? NOTHING : { value: whole, kind: typeof whole === 'number' ? 'number' : 'text' };
  const trimmed = applyAggregateFns(typed, scope, rows, known);
  if (!trimmed) return NOTHING;
  const refKind = (name) => (kindOf ? kindOf(name) : null) || null;
  const dateOf = (raw) => (typeof raw === 'number' ? raw : parseDateTime(raw));

  // Whole formula is a single bracket: "[Sku Name]" → that header's value
  // exactly as it is (like a plain mapping — "00123" stays "00123", a SKU
  // stays the whole SKU); "[Cost + 250]" → arithmetic.
  const single = trimmed.startsWith('[') && trimmed.endsWith(']') && trimmed.indexOf(']', 1) === trimmed.length - 1;
  const passThrough = (inner) => {
    const res = resolveInner(inner, scope, known);
    if (res == null) return NOTHING;
    const kind = refKind(canonicalRef(inner, known));
    if (kind === 'date') {
      const ts = dateOf(res);
      return ts == null ? { value: res, kind: 'text' } : { value: ts, kind: 'date' };
    }
    return { value: res, kind: kind === 'days' ? 'days' : typeof res === 'number' ? 'number' : 'text' };
  };
  if (single) return passThrough(trimmed.slice(1, -1).trim());

  const tokens = tokenize(trimmed, known);
  if (!tokens.length) return NOTHING;
  // Nothing but one header named without brackets ("Sku Name") — the same
  // exact copy of its value, not a number read out of it.
  if (tokens.length === 1 && tokens[0].type === 'ref') return passThrough(tokens[0].name);

  // Mode: date maths when a TODAY() or a date ref is involved; else
  // arithmetic if every ref resolves to a number; else text-join.
  let allNumeric = true;
  let dated = tokens.some((t) => t.type === 'today');
  for (const t of tokens) {
    if (t.type !== 'ref') continue;
    if (!hasOwn(scope, t.name)) return NOTHING;
    const val = scope[t.name];
    if (val == null || String(val).trim() === '') return NOTHING;
    if (refKind(t.name) === 'date') dated = true;
    else if (Number.isNaN(toNumber(val))) allNumeric = false;
  }

  if (dated || allNumeric) {
    try {
      const resolved = [];
      for (const t of tokens) {
        if (t.type === 'today') resolved.push({ type: 'num', kind: 'date', value: startOfToday(now) });
        else if (t.type !== 'ref') resolved.push(t);
        else if (refKind(t.name) === 'date') {
          const ts = dateOf(scope[t.name]);
          if (ts == null) return NOTHING; // text that isn't a date
          resolved.push({ type: 'num', kind: 'date', value: ts });
        } else {
          const n = toNumber(scope[t.name]);
          if (Number.isNaN(n)) return NOTHING; // text has no place in date maths
          resolved.push({ type: 'num', kind: refKind(t.name) === 'days' ? 'days' : 'num', value: n });
        }
      }
      const out = parse(resolved);
      if (!Number.isFinite(out.v)) return NOTHING;
      if (out.k === 'date') return { value: out.v, kind: 'date' };
      return { value: roundCalc(out.v), kind: out.k === 'days' ? 'days' : 'number' };
    } catch {
      return NOTHING;
    }
  }

  // Text-join.
  let str = '';
  for (const t of tokens) {
    if (t.type === 'ref') {
      const val = resolveInner(t.name, scope, known);
      if (val == null) return NOTHING;
      str += val;
    } else {
      str += t.raw ?? t.value ?? '';
    }
  }
  return { value: str, kind: 'text' };
}

// Why `formula` can't be read at all, or '' when it can: text it doesn't
// know (an edit's leftover "In])-SUM(…"), a "(" not closed, an operator with
// nothing beside it, IF with the wrong number of parts. Read the way
// evaluateFormulaTyped reads it, with every header, TOTAL() and SUM / COUNT
// / … call standing in as 1 — so a formula that passes can still give
// nothing on a row where a header it reads is blank; that is not a problem
// with the formula. A [name] that isn't a header is left to the caller to
// name (it stands in as 1 here). `refNames` = every header name. Pure.
export function formulaReadProblem(formula, refNames = []) {
  let text = String(formula ?? '').trim().replace(/^=\s*/, '');
  if (!text) return '';
  const known = namesOf(refNames);
  text = text.replace(TOTAL_RE, ' 1 ');
  const calls = callsOf(text);
  if (calls.length) {
    let out = '';
    let at = 0;
    for (const call of calls) {
      out += `${text.slice(at, call.index)} 1 `;
      at = call.index + call.length;
    }
    text = out + text.slice(at);
  }
  text = text.replace(/\[[^[\]]*\]/g, ' 1 ');
  // Whatever the tokenizer passes over is dropped without a word — say it.
  const re = new RegExp(buildTokenRegex(known.labels).source, 'gi');
  let last = 0;
  for (const m of text.matchAll(re)) {
    const gap = text.slice(last, m.index).trim();
    if (gap) return `Can’t read “${shortGap(gap)}” — a typo, or text left over from an edit`;
    last = m.index + m[0].length;
  }
  const tail = text.slice(last).trim();
  if (tail) return `Can’t read “${shortGap(tail)}” — a typo, or text left over from an edit`;
  const tokens = tokenize(text, known).map((t) => (t.type === 'ref' || t.type === 'today' ? { type: 'num', value: 1 } : t));
  try {
    parse(tokens);
  } catch {
    return 'It doesn’t add up as written — a “(” not closed, an extra “)”, an operator with nothing beside it, or IF with the wrong number of parts';
  }
  return '';
}
const shortGap = (s) => (s.length > 30 ? `${s.slice(0, 30)}…` : s);

export function evaluateFormula(formula, scope = {}, refNames = [], rows = null, opts = {}) {
  return evaluateFormulaTyped(formula, scope, refNames, rows, opts).value;
}

// Convenience: evaluate a { type, formula } value block. `type` 'number' takes
// the formula as a literal constant; 'text' returns it verbatim.
export function evaluateValueBlockTyped(block, scope, refNames, rows = null, opts = {}) {
  if (!block || typeof block !== 'object') return NOTHING;
  if (block.type === 'number') {
    const n = toNumber(block.formula);
    return { value: Number.isNaN(n) ? 0 : n, kind: 'number' };
  }
  if (block.type === 'text') return { value: block.formula ?? '', kind: 'text' };
  return evaluateFormulaTyped(block.formula, scope, refNames, rows, opts);
}
