// Template Settings › Header › "Headers Formula Info" (HeaderFormulaInfoModal):
// how to write a formula, how mapping works, and a look over this template's
// own formula and mapped headers with what each does and what may be wrong.
//
// Every formula example below is worked out by tests/formulaGuide.test.mjs
// against DEMO with the real engine (formula.js), and its `show` must be what
// the dashboard shows for it — so the guide can't drift from what formulas
// actually do. Pure — no React.

import { aggregateCalls, describeCall, formulaRefs, hasTotalRef, totalRefNames } from './formula';
import { GENERAL_GROUP_ID } from './headerGroups';
import { rowValueReader } from './resolveTemplate';
import { AGGREGATE_BUILTIN_NAMES } from '@/data/templateSchema';

const day = (y, m, d) => new Date(y, m - 1, d).getTime();

// The sample values the examples are worked out with. `scope` = one table
// row's headers; `rows` = the sheet rows inside it (what COUNT / SUM / …
// go over); `totals` = the table's Total row (TOTAL()).
export const DEMO = {
  scope: {
    'Customer Return': 7, 'Dispatch Order': 48, 'All Orders': 50, RTO: 3, Delivered: 45, Cancelled: 2,
    'Product Cost': 200, 'Final P&L': -150.5, Qty: 30, 'Shipping Cost': 72.5, 'Order Wise Settlement': 1000,
    Brand: 'Nirmita', 'SKU ID': '10301-35-WT',
    'Order Date': day(2026, 11, 1), 'Settlement Date': day(2026, 11, 8),
    'Row Count': 50, 'SKU Count': 4, 'Ads %': 5,
  },
  rows: [
    { 'Order-Id': 'A1', '&MS Status': 'Delivered', 'Order Wise Settlement': 500 },
    { 'Order-Id': 'A2', '&MS Status': 'Return', 'Order Wise Settlement': -120, 'Return Reason': 'Size issue' },
    { 'Order-Id': 'A3', '&MS Status': 'RTO_COMPLETE', 'Order Wise Settlement': 0 },
    { 'Order-Id': 'A4', '&MS Status': 'Delivered', 'Order Wise Settlement': 450 },
    { 'Order-Id': 'A5', '&MS Status': 'Cancelled', 'Order Wise Settlement': '' },
    { 'Order-Id': 'A6', '&MS Status': 'RTO', 'Order Wise Settlement': 0 },
  ],
  dates: ['Order Date', 'Settlement Date'],
  totals: { 'All Orders': 500, 'Final P&L': 12000, 'Customer Return': 70, Qty: 300 },
  now: new Date(2026, 11, 1, 10).getTime(), // "today" = 01/12/2026
};
export const DEMO_NAMES = [...new Set([...Object.keys(DEMO.scope), ...DEMO.rows.flatMap((r) => Object.keys(r))])];

// What the sample values look like, in a line, for the top of the guide.
export const DEMO_SUMMARY = [
  'One table row: Customer Return 7 · Dispatch Order 48 · All Orders 50 · RTO 3 · Delivered 45 · Product Cost 200 · Final P&L −150.5 · Qty 30 · Shipping Cost 72.5 · Order Wise Settlement 1000 · Brand Nirmita · SKU ID 10301-35-WT · Order Date 01/11/2026 · Settlement Date 08/11/2026 · Row Count 50 · SKU Count 4 · Ads % 5',
  'Its 6 sheet rows (&MS Status): Delivered (settlement 500) · Return (−120, reason "Size issue") · RTO_COMPLETE (0) · Delivered (450) · Cancelled (blank) · RTO (0)',
  'The Total row: All Orders 500 · Final P&L 12000 · Customer Return 70 · Qty 300 · Today: 01/12/2026',
];

// { title, text, points[], examples: [{ formula, show, format?, say, wrong? }] }
// `format` = how the result is shown (a header's Format): 'pct' | 'money'
// (plain number, the default) | 'text'. `wrong` = the mistake `formula` fixes.
export const FORMULA_GUIDE = [
  {
    id: 'basics',
    title: 'The basics',
    text: 'Write a header’s name in square brackets — [Customer Return]. Use + − × ÷ (* and /), ^ for power, and round brackets ( ) to group.',
    points: [
      'Capital letters in a name don’t matter, and a "=" at the start is fine, like in Excel.',
      'If any header the formula reads is blank, the whole answer is blank.',
      'Dividing by 0 gives a blank, not an error.',
      '% after a number means per cent: 18% is 0.18.',
      'Answers keep 6 digits after the point while they are worked out; the screen shows up to 3 (14.583).',
    ],
    examples: [
      { formula: '[Customer Return] + [RTO]', show: '10', say: 'Adds two counts: 7 + 3.' },
      { formula: '([Customer Return]*100)/[Dispatch Order]', show: '14.583%', format: 'pct', say: 'Return % of dispatched orders: 7 × 100 ÷ 48.' },
      { formula: '[Product Cost] * 18%', show: '36', say: '18 per cent of the product cost (200).' },
      { formula: '[Final P&L] / [Dispatch Order]', show: '-3.135', say: 'P&L per dispatched order: −150.5 ÷ 48.' },
      { formula: '=[Order Wise Settlement] - [Shipping Cost]', show: '927.5', say: 'Settlement after shipping. The "=" at the start is allowed.' },
    ],
  },
  {
    id: 'rows',
    title: 'Count and add up rows — COUNT, COUNTUNIQUE, SUM, AVG, MIN, MAX, VALUE',
    text: 'These go over all the sheet rows inside one table row — for example every order of one SKU. Name a header, and if you want, the values to keep.',
    points: [
      'COUNT([X]) counts rows where X has a value. COUNT([X], "A", "B") counts only rows where X is A or B.',
      'SUM([X], [Y], "A") adds X only on rows where Y is A (like SUMIF in Excel). AVG, MIN, MAX and VALUE work the same way.',
      'More than one condition: SUM([X], [Y], "A", [Z], "B") adds X only on rows where Y is A and Z is B (like SUMIFS).',
      '"=" keeps the rows where a header is blank, "<>" the rows where it has a value: COUNT([Order-Id], [Transaction-Id], "=") counts the orders not paid yet.',
      'Matching ignores capital letters, spaces, _ and - : "RTO Complete" matches RTO_COMPLETE. * means any text: "rto*" matches RTO, RTO_COMPLETE and RTO_LOCKED.',
      'The whole value must match: "Return" does not count "Customer Return" — list both.',
      'They count rows, not different orders: an order on 2 rows counts 2. COUNTUNIQUE([Order-Id]) counts the different orders — that order once.',
      '"<>A" keeps every value but A: SUM([X], [Sale], "<>0") adds X only on rows with a sale.',
    ],
    examples: [
      { formula: 'COUNT([Order-Id])', show: '6', say: 'Every row that has an Order Id.' },
      { formula: 'COUNT([&MS Status], "Delivered")', show: '2', say: 'Only the Delivered rows.' },
      { formula: 'COUNT([&MS Status], "RTO", "RTO Complete")', show: '2', say: 'RTO and RTO_COMPLETE both count.' },
      { formula: 'COUNT([&MS Status], "rto*")', show: '2', say: 'Every status that starts with "rto".' },
      { formula: 'SUM([Order Wise Settlement], [&MS Status], "Delivered")', show: '950', say: 'Settlement of Delivered rows only: 500 + 450.' },
      { formula: 'AVG([Order Wise Settlement])', show: '166', say: 'Average settlement of the rows that have one (the blank row is left out).' },
      { formula: 'MAX([Order Wise Settlement])', show: '500', say: 'The largest settlement. MIN gives the smallest (−120).' },
      { formula: '(COUNT([&MS Status], "Return")*100)/COUNT([Order-Id])', show: '16.667%', format: 'pct', say: 'Return rows as a % of all rows: 1 × 100 ÷ 6.' },
      { formula: 'VALUE([Return Reason], [&MS Status], "Return")', show: 'Size issue', format: 'text', say: 'The text of Return Reason on the Return rows.' },
    ],
  },
  {
    id: 'if',
    title: 'Conditions — IF and comparisons',
    text: 'A comparison ( >  <  >=  <=  =  <> ) gives 1 when it is true and 0 when not. IF(condition, then, else) picks one of two answers.',
    points: [
      'Comparisons work on numbers and dates, not on text. To test text, count it: COUNT([&MS Status], "Return") > 0.',
      'Leave out the "else" part and it is 0.',
      'Use IF to avoid dividing by 0.',
    ],
    examples: [
      { formula: 'IF([Final P&L] > 0, [Final P&L], 0)', show: '0', say: 'Profit only — a loss (−150.5) shows 0.' },
      { formula: 'IF([Dispatch Order] = 0, 0, ([Customer Return]*100)/[Dispatch Order])', show: '14.583%', format: 'pct', say: 'The return %, but 0 instead of a blank when nothing was dispatched.' },
      { formula: '[Customer Return] >= 5', show: '1', say: '7 is 5 or more, so 1 (true).' },
      { formula: 'IF(COUNT([&MS Status], "Return") > 0, 1, 0)', show: '1', say: '1 when at least one row is a Return.' },
    ],
  },
  {
    id: 'round',
    title: 'Rounding and number tools — ROUND, ABS, CEIL, FLOOR, SQRT',
    text: 'ROUND(x, places) rounds to that many digits. ABS(x) drops the minus sign. CEIL(x) rounds up and FLOOR(x) rounds down to a whole number. SQRT(x) is the square root.',
    points: ['ROUND with no places rounds to a whole number.', 'You don’t need ROUND just for the screen — it shows up to 3 digits by itself.'],
    examples: [
      { formula: 'ROUND(([Customer Return]*100)/[Dispatch Order], 1)', show: '14.6%', format: 'pct', say: '14.583 rounded to 1 digit.' },
      { formula: 'ABS([Final P&L])', show: '150.5', say: 'The loss without its minus sign.' },
      { formula: 'CEIL([Qty] / 12)', show: '3', say: 'Boxes of 12 needed for 30 pieces (rounds up).' },
      { formula: 'FLOOR([Qty] / 12)', show: '2', say: 'Full boxes of 12 (rounds down).' },
      { formula: 'SQRT([Qty] * 30)', show: '30', say: 'Square root of 900.' },
    ],
  },
  {
    id: 'dates',
    title: 'Dates — TODAY() and date maths',
    text: 'Headers of type Date can be used in maths. TODAY() is today’s date.',
    points: ['Date − Date gives a number of days.', 'Date + 7 gives the date 7 days later.', 'The header must be of type Date — a date kept as Text can’t do maths.'],
    examples: [
      { formula: '[Settlement Date] - [Order Date]', show: '7 days', say: 'Days from order to settlement.' },
      { formula: 'TODAY() - [Order Date]', show: '30 days', say: 'How many days ago it was ordered.' },
      { formula: '[Order Date] + 7', show: '08/11/2026', say: 'The date one week after the order.' },
      { formula: 'IF(TODAY() - [Order Date] > 15, 1, 0)', show: '1', say: '1 when the order is more than 15 days old.' },
    ],
  },
  {
    id: 'total',
    title: 'The Total row — TOTAL([X])',
    text: 'TOTAL([X]) is X’s value on the Total row of the table you are looking at. Use it for "share of the total".',
    points: [
      'Write round brackets: TOTAL([All Orders]). TOTAL[All Orders] does not work — the word TOTAL is ignored.',
      'X can be any header — shown as a column in that tab or not.',
      'X’s Total follows that column’s Total row rule in the tab (Auto, Sum, Average…).',
      'In a Title Card or a Graph, TOTAL([X]) is simply X — it is already the whole table.',
      'To TOTAL a SUM or COUNT, give it a header of its own and TOTAL that header.',
    ],
    examples: [
      { formula: '([Dispatch Order]*100)/TOTAL([All Orders])', show: '9.6%', format: 'pct', say: 'This row’s 48 dispatched orders out of the table’s 500 orders.' },
      { formula: '([Final P&L]*100)/TOTAL([Final P&L])', show: '-1.254%', format: 'pct', say: 'This row’s share of the whole table’s P&L.' },
      { formula: '([Customer Return]*100)/TOTAL([Customer Return])', show: '10%', format: 'pct', say: '7 of the table’s 70 returns.' },
      { formula: '[Qty] - TOTAL([Qty]) / [SKU Count]', show: '-45', say: 'This quantity minus the average per SKU (300 ÷ 4).' },
    ],
  },
  {
    id: 'text',
    title: 'Text',
    text: 'When a header holds text, the formula joins the pieces together with the signs between them.',
    points: ['[X] alone copies X exactly — "00123" stays "00123".', 'Maths and comparisons don’t work on text.', 'Only signs like - / + join; a space or _ between two names is dropped.'],
    examples: [
      { formula: '[Brand]-[SKU ID]', show: 'Nirmita-10301-35-WT', format: 'text', say: 'Brand and SKU joined with a dash.' },
      { formula: '[Brand]/[SKU ID]', show: 'Nirmita/10301-35-WT', format: 'text', say: 'Joined with a slash.' },
      { formula: '[SKU ID]', show: '10301-35-WT', format: 'text', say: 'An exact copy of the SKU ID.' },
      { formula: 'VALUE([&MS Status])', show: 'Delivered, Return, RTO_COMPLETE, Cancelled, RTO', format: 'text', say: 'Every different status in the rows.' },
    ],
  },
  {
    id: 'builtin',
    title: 'Built-in names',
    text: 'The dashboard fills these itself: [Row Count] (sheet rows), [SKU Count] (SKUs), [Settled SKU Count] and [Ads %].',
    points: ['Use them like any header name.'],
    examples: [
      { formula: '[Row Count]', show: '50', say: 'Sheet rows in the table.' },
      { formula: '[Final P&L] / [SKU Count]', show: '-37.625', say: 'P&L per SKU: −150.5 ÷ 4.' },
      { formula: '[Order Wise Settlement] * [Ads %] / 100', show: '50', say: 'The ads share of the settlement (5%).' },
      { formula: '[Row Count] - [Dispatch Order]', show: '2', say: 'Rows that were not dispatched.' },
    ],
  },
  {
    id: 'mistakes',
    title: 'Common mistakes',
    text: 'Each line shows what was written, and what to write instead.',
    points: [],
    examples: [
      { wrong: 'TOTAL[All Orders]', formula: 'TOTAL([All Orders])', show: '500', say: 'TOTAL needs round brackets — without them the word TOTAL is ignored.' },
      { wrong: '[Customer Return]/[Dispatch Order]', formula: '([Customer Return]*100)/[Dispatch Order]', show: '14.583%', format: 'pct', say: 'A % header needs ×100 — without it 7 ÷ 48 shows 0.146%.' },
      { wrong: 'IF([&MS Status] = "Return", 1, 0)', formula: 'COUNT([&MS Status], "Return")', show: '1', say: 'Comparisons don’t work on text — count the value instead.' },
      { wrong: 'COUNT([&MS Status], "RTO")', formula: 'COUNT([&MS Status], "RTO", "RTO Complete")', show: '2', say: 'The whole value must match, so RTO_COMPLETE needs its own value (or "rto*").' },
      { wrong: '[Dispatch Order]/[All Orders]  (named "… Contribution %", in a category)', formula: '([Dispatch Order]*100)/TOTAL([All Orders])', show: '9.6%', format: 'pct', say: 'A header named "…Contribution…" in a category is turned into a share of its column’s Total by itself — unless its formula uses TOTAL(). Write the share yourself with TOTAL().' },
    ],
  },
];

// { title, text, points[], examples: [{ what, result }] } — mapping isn't a
// formula, so these are worded, not worked out.
export const MAPPING_GUIDE = [
  {
    id: 'sheet',
    title: 'Map sheet columns to a header',
    text: 'For each Market Place: tick one Our Header, tick the sheet columns (from any of its files) and click Mapped. It is saved at once for that Market Place — no new version needed.',
    points: [
      'One header can take several columns — usually one per file. Each sheet row takes the first of them that has a value.',
      'A column mapped from a named File › Sheet is read only from that sheet.',
      'Each Market Place maps its own columns to the same Our Header.',
      'Click × on a mapped box to remove that one column.',
    ],
    examples: [
      { what: 'Order-Id ← Meesho "Sub Order No" (Payment File and Order File)', result: 'Every Meesho row gets its Order Id, whichever file it came from.' },
      { what: '&MS Status ← "Live Order Status" (Payment File) and "Reason for Credit Entry" (Order File)', result: 'A payment row reads Live Order Status; an Order File row (cancelled orders, for example) reads Reason for Credit Entry.' },
      { what: '&MS SKU ID ← "Supplier SKU" (Payment File) and "SKU" (Order File)', result: 'Orders that are only in the Order File still get their SKU, instead of landing in "(Blank)".' },
      { what: 'Order-Id ← Meesho "Sub Order No", Flipkart "Order ID"', result: 'One shared Order-Id header, filled from each marketplace’s own column.' },
    ],
  },
  {
    id: 'ours',
    title: 'Map Our Headers into a shared header',
    text: 'In the Our Headers column, tick sub headers (for example the &MS and &FL ones) and click Mapped. It can go into a Number, Text or Date header — not a Formula. It is saved with the version: Save New Version, then publish.',
    points: [
      'A dashboard row of one marketplace (its Account Name — "Meesho_<Brand>") shows that marketplace’s own sub header (Meesho_X), whatever the others give on it.',
      'A row holding several marketplaces’ orders (the same SKU on Meesho and Flipkart) works each sub header out on its own marketplace’s orders, then adds them up or averages them — the Sum / Avg buttons beside the header. Counts and amounts: Sum. A %, an average, a per-order value: Avg. Its Total row and Title Cards add the rows up the same way.',
      'A single sheet row (the Transactions page) takes the FIRST sub header that has a value on it, in the order they were mapped.',
      'A Number header mapped to a Formula sub header (a % for example) shows exactly that sub header’s value.',
      'A Number header mapped to plain Number sub headers adds its rows up — the same total.',
      'It follows TOTAL() too: when the sub header uses the Total row, the shared header shows the same answer.',
      'On a single sheet row order still matters: a Formula sub header that has a value on every row — a COUNT gives 0, still a value, on other marketplaces’ rows — stops those rows there. Put such a sub header last. ("This template" shows which ones do.)',
    ],
    examples: [
      { what: 'Customer Return (Number) ← &FL Customer Return, &MS Customer Return', result: 'Each marketplace’s rows show their own return count.' },
      { what: 'Dispatch to Cust Return % (Number) ← &FL Dispatch Cust Return %, &MS Dispatch Cust Return %', result: 'Shows 14.583% — exactly what &MS Dispatch Cust Return % shows.' },
      { what: 'SKU ID (Text) ← &MS SKU ID, &FL SKU ID', result: 'The SKU text from whichever marketplace the row belongs to.' },
      { what: 'Order Date (Date) ← &MS Order Date, &FL Order Date', result: 'The order date; a row group shows its earliest date or a date range.' },
    ],
  },
  {
    id: 'fixed',
    title: 'Headers the dashboard fills itself',
    text: 'These don’t need a sheet column — the dashboard gives them a value.',
    points: ['They can still be mapped to a sheet column; a value of their own comes first.'],
    examples: [
      { what: 'Account Name', result: 'The Market Place_Brand picked on the dashboard before an upload — e.g. Meesho_Nirmita.' },
      { what: 'Size', result: 'The mapped size column; else a column named Size / Variant / Variation is found by itself.' },
      { what: 'Product Cost · Product GST In · Final Product Cost · Office Expense (Per Order) · Master SKU', result: 'Typed per SKU on the dashboard, or from the SKU Cost sheet.' },
      { what: 'Review · Reason', result: 'Yes / No and its reason, set per transaction on the Transactions page.' },
    ],
  },
  {
    id: 'shown',
    title: 'Shown, hidden and the Total row',
    text: 'Showing or hiding a column only changes the screen. Formulas, TOTAL() and mapping always use every header.',
    points: [
      'Each tab sets how each column’s Total row is worked out (Tab › Total row).',
      'Auto: numbers add up, a ratio formula is worked out again over the totals, a % is averaged, text is left blank.',
      'Formula: [X] in a Total formula is X’s total; SUM([X]) / COUNT([X], "A") go down the table’s rows.',
    ],
    examples: [
      { what: 'Total of Dispatch Order — Auto', result: 'The sum of the column.' },
      { what: 'Total of Dispatch to Cust Return % — Average', result: 'The average of the rows’ % (not the overall %).' },
      { what: 'Total of Dispatch to Cust Return % — Formula ([Customer Return]*100)/[Dispatch Order]', result: 'The overall %: all returns ÷ all dispatched orders.' },
      { what: '&MS All Orders hidden, used in TOTAL([&MS All Orders])', result: 'Still worked out — hidden only means no column.' },
    ],
  },
];

// ─── This template ────────────────────────────────────────────────────────────

const nameKey = (s) => String(s ?? '').trim().toLowerCase();
const QUOTED = /"[^"]*"|“[^”]*”|'[^']*'/g;
const isFormula = (h) => h?.type === 'formula' && String(h.formula || '').trim() !== '';

// A formula header in plain words: each SUM / COUNT / … call, each TOTAL(),
// and the headers it reads.
export function explainFormula(h, headers = []) {
  const refNames = [...headers.map((x) => x.name), ...AGGREGATE_BUILTIN_NAMES];
  const lines = aggregateCalls(h.formula).map(describeCall);
  for (const name of totalRefNames(h.formula)) lines.push(`TOTAL([${name}]) is ${name} on the Total row of the table shown.`);
  for (const m of String(h.formula || '').matchAll(/COUNT\(\s*\[Account Name\]\s*,\s*["“]([^"”*]+)\*["”]\s*\)\s*>\s*0/gi)) {
    lines.push(`COUNT([Account Name], "${m[1]}*") > 0 checks the rows are ${m[1]} orders (their Account Name starts with ${m[1]}) — so it works only on ${m[1]} rows.`);
  }
  if (/\bIF\s*\(/i.test(h.formula)) lines.push('Picks its answer with IF.');
  if (/(^|[^\d.])1\s*\/\s*0(?![\d.])/.test(String(h.formula || '').replace(QUOTED, '""'))) {
    lines.push('1/0 gives a blank on purpose (dividing by 0 is blank) — so the cell stays empty, not 0, where the IF test fails.');
  }
  const reads = formulaRefs(h.formula, refNames);
  if (reads.length) lines.push(`Reads: ${reads.join(', ')}.`);
  return lines;
}

// What may be wrong with a formula header — [] when nothing. `groupOf(id)`
// = the header's category (GENERAL_GROUP_ID when none).
export function formulaWarnings(h, headers = [], groupOf = () => GENERAL_GROUP_ID) {
  const out = [];
  const text = String(h.formula || '');
  const bare = text.replace(QUOTED, '""');
  if (/\bTOTAL\s*\[/i.test(bare)) out.push('TOTAL needs round brackets: write TOTAL([Header]), not TOTAL[Header] — without them the word TOTAL is ignored.');
  const known = new Set([...headers.map((x) => nameKey(x.name)), ...AGGREGATE_BUILTIN_NAMES.map(nameKey)]);
  const refNames = [...headers.map((x) => x.name), ...AGGREGATE_BUILTIN_NAMES];
  const missing = new Set();
  for (const m of bare.matchAll(/\[([^[\]]+)\]/g)) {
    const inner = m[1].trim();
    if (known.has(nameKey(inner)) || /^-?\d+(\.\d+)?$/.test(inner)) continue;
    if (!formulaRefs(inner, refNames).length) missing.add(inner);
  }
  for (const name of missing) out.push(`[${name}] is not a header name — check the spelling. A formula with an unknown name shows nothing.`);
  const outside = bare.replace(/\[[^[\]]*\]/g, '');
  if (h.format === 'pct' && outside.includes('/') && !outside.includes('100') && !outside.includes('%')) {
    out.push('This header shows a %, but the formula divides without ×100 — 627 ÷ 5801 would show 0.108% instead of 10.808%. Add *100 if you want a percent.');
  }
  // A real comparison sits outside the quotes ([Status] = "Return") — not a
  // SUM / COUNT filter value like "=" or "<>Cancelled", which is inside them.
  if (/(=|<>|!=)\s*""|""\s*(=|<>|!=)/.test(bare)) {
    out.push('Comparing with text ( = "…" ) doesn’t work — comparisons are for numbers and dates. Count the value instead: COUNT([Status], "Return").');
  }
  if (/contribution/i.test(h.name || '') && groupOf(h.id) !== GENERAL_GROUP_ID && !hasTotalRef(text)) {
    out.push('Its name has "Contribution" and it is in a category, so the dashboard shows each row’s share of this column’s Total (value × 100 ÷ Total) instead of the formula’s own answer. To show your own share, use TOTAL() in the formula, or move it to General.');
  }
  return out;
}

// A sheet row from some other marketplace — none of this one's columns, no
// account: what a sub header gives there decides whether rows get past it.
const OTHER_ROW = { meta: {}, company: '', brand: '', platform: '' };
const hasValue = (v) => v != null && String(v).trim() !== '';

// A header mapped from other Our Headers: its sub headers in order, what it
// shows, notes, and what may be wrong. A row takes the FIRST sub header with
// a value on it, so a Formula sub header that has a value even on rows
// without its marketplace's columns (a COUNT gives 0 there) stops every
// other marketplace's rows from reaching theirs — worked out with the real
// engine (rowValueReader) on such a row.
export function mappingInfo(h, headers = []) {
  const byId = new Map(headers.map((x) => [x.id, x]));
  const subs = (h.fromHeaders || []).map((id) => ({ id, header: byId.get(id) || null }));
  const warnings = [];
  const notes = [];
  if (subs.some((s) => !s.header)) warnings.push('A mapped sub header no longer exists — remove it from the mapping.');
  const found = subs.filter((s) => s.header);
  const read = rowValueReader(headers);
  const blocking = found
    .map((s, i) => ({ ...s, i, value: isFormula(s.header) ? read(s.header, OTHER_ROW) : undefined }))
    .filter((s) => hasValue(s.value));
  if (blocking.length > 1) {
    warnings.push(`${blocking.map((s) => `${s.header.name} (${s.value})`).join(' and ')} have a value on every row, even other marketplaces’ — so only the first of them is ever used. Use one Formula for every marketplace instead (for example over the shared count headers).`);
  } else if (blocking.length === 1 && blocking[0].i < found.length - 1) {
    const [b] = blocking;
    warnings.push(`${b.header.name} gives ${b.value} even on other marketplaces’ rows (it has a value there), so those rows stop at it and never reach ${found.slice(b.i + 1).map((s) => s.header.name).join(', ')}. Move ${b.header.name} to the end of the list: remove it with × and map it again — a new mapping goes to the end.`);
  }
  if (String(h.formula || '').trim()) {
    notes.push(`It also has formula text saved (${h.formula}) — that is not used, because its type is ${h.type[0].toUpperCase()}${h.type.slice(1)}. The mapping gives its value.`);
  }
  let shows;
  if (h.type === 'number') {
    shows = found.some((s) => isFormula(s.header))
      ? 'Shows exactly the value of the sub header a row takes it from — a Formula sub header (like a %) keeps its own answer.'
      : 'Adds up the rows’ values of the sub headers.';
  } else if (h.type === 'date') shows = 'Shows the date — a group of rows shows its earliest date or a range.';
  else shows = 'Shows the text — when a group’s rows differ, every different value is listed.';
  return { subs, shows, notes, warnings };
}

// This template's formula headers and mapped headers, for the guide's last
// tab — each with what it does and what may be wrong. `query` filters by
// name or formula text.
export function templateFormulaReport(headers = [], { groupOf, query = '' } = {}) {
  const q = nameKey(query);
  const hit = (h) => !q || nameKey(h.name).includes(q) || nameKey(h.formula).includes(q)
    || (h.fromHeaders || []).some((id) => nameKey(headers.find((x) => x.id === id)?.name).includes(q));
  const formulas = headers.filter((h) => isFormula(h) && hit(h)).map((h) => ({ header: h, lines: explainFormula(h, headers), warnings: formulaWarnings(h, headers, groupOf) }));
  const mapped = headers.filter((h) => h.type !== 'formula' && h.fromHeaders?.length && hit(h)).map((h) => ({ header: h, ...mappingInfo(h, headers) }));
  return { formulas, mapped, warningCount: [...formulas, ...mapped].reduce((n, x) => n + x.warnings.length, 0) };
}
