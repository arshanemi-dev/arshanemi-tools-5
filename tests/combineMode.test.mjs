import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTemplate } from '../lib/profitLoss/resolveTemplate.js';
import { tableTotals } from '../lib/profitLoss/tableTotals.js';
import { canCombine, combineOf, combineValues } from '../lib/profitLoss/combineMode.js';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';

// Template Settings › Header › the Sum / Avg buttons on every main header
// (lib/profitLoss/combineMode.js): one dashboard row holding more than one
// marketplace's orders — the same SKU sold on Meesho and on Flipkart — works
// each marketplace's sub header out over its own orders, then the main
// header is those added up (Sum) or averaged (Avg).

const link = (marketplaceId, headerId) => ({ marketplaceLink: { marketplaceId, headerId } });
const ORDER = { id: RESERVED_HEADER_IDS.orderId, name: 'Order-Id', type: 'text' };
const SKU = { id: 'h_sku', name: 'SKU', type: 'text', primitive: 'sku' };

// Our Headers, each mapped from its two sub headers.
const ALL = { id: 'h_all', name: 'All Orders', type: 'number', format: 'int', combine: 'sum', fromHeaders: ['ms_all', 'fl_all'] };
const RET = { id: 'h_ret', name: 'Customer Return', type: 'number', format: 'int', combine: 'sum', fromHeaders: ['ms_ret', 'fl_ret'] };
const PCT = { id: 'h_pct', name: 'Return %', type: 'number', format: 'pct', combine: 'avg', fromHeaders: ['ms_pct', 'fl_pct'] };
const SALES = { id: 'h_sales', name: 'Net Sales', type: 'number', combine: 'sum', fromHeaders: ['ms_sales', 'fl_sales'] };
// A formula Our Header over the main headers — worked out over the whole row.
const RATIO = { id: 'h_ratio', name: 'Return Share', type: 'formula', format: 'pct', formula: '[Customer Return]*100/[All Orders]' };

// Meesho's and Flipkart's own headers. Plain COUNTs — no "only on my rows"
// guard: on a row holding both, each is worked out on its own orders.
const MS_STATUS = { id: 'ms_status', name: 'Meesho_Status', type: 'text', ...link('mp_ms', 'h_status') };
const FL_STATUS = { id: 'fl_status', name: 'Flipkart_Status', type: 'text', ...link('mp_fl', 'h_status') };
const STATUS = { id: 'h_status', name: 'Status', type: 'text', fromHeaders: ['ms_status', 'fl_status'] };
const MS_ALL = { id: 'ms_all', name: 'Meesho_All Orders', type: 'formula', formula: 'COUNTUNIQUE([Order-Id])', ...link('mp_ms', 'h_all') };
const FL_ALL = { id: 'fl_all', name: 'Flipkart_All Orders', type: 'formula', formula: 'COUNTUNIQUE([Order-Id])', ...link('mp_fl', 'h_all') };
const MS_RET = { id: 'ms_ret', name: 'Meesho_Customer Return', type: 'formula', formula: 'COUNT([Meesho_Status], "Return")', ...link('mp_ms', 'h_ret') };
const FL_RET = { id: 'fl_ret', name: 'Flipkart_Customer Return', type: 'formula', formula: 'COUNT([Flipkart_Status], "Return")', ...link('mp_fl', 'h_ret') };
const MS_PCT = { id: 'ms_pct', name: 'Meesho_Return %', type: 'formula', format: 'pct', formula: '[Meesho_Customer Return]*100/[Meesho_All Orders]', ...link('mp_ms', 'h_pct') };
const FL_PCT = { id: 'fl_pct', name: 'Flipkart_Return %', type: 'formula', format: 'pct', formula: '[Flipkart_Customer Return]*100/[Flipkart_All Orders]', ...link('mp_fl', 'h_pct') };
const MS_SALE = { id: 'ms_sale', name: 'Meesho_Sale', type: 'number', ...link('mp_ms', 'h_sale') };
const FL_SALE = { id: 'fl_sale', name: 'Flipkart_Sale', type: 'number', ...link('mp_fl', 'h_sale') };
const SALE = { id: 'h_sale', name: 'Sale', type: 'number', fromHeaders: ['ms_sale', 'fl_sale'] };
const MS_SALES = { id: 'ms_sales', name: 'Meesho_Net Sales', type: 'formula', formula: 'SUM([Meesho_Sale])', ...link('mp_ms', 'h_sales') };
const FL_SALES = { id: 'fl_sales', name: 'Flipkart_Net Sales', type: 'formula', formula: 'SUM([Flipkart_Sale])', ...link('mp_fl', 'h_sales') };

const HEADERS = [
  SKU, ORDER, STATUS, MS_STATUS, FL_STATUS, SALE, MS_SALE, FL_SALE,
  ALL, RET, PCT, SALES, RATIO, MS_ALL, FL_ALL, MS_RET, FL_RET, MS_PCT, FL_PCT, MS_SALES, FL_SALES,
];
const MARKETPLACES = [{ id: 'mp_ms', name: 'Meesho' }, { id: 'mp_fl', name: 'Flipkart' }];

// SKU S1 — Meesho: 4 orders, 1 returned (25%), ₹100 each. Flipkart: 2
// orders, 1 returned (50%), ₹300 each. SKU S2 — Meesho only: 2 orders, none
// returned, ₹50 each.
const row = (mp, sku, i, status, sale) => ({
  rowId: `${mp}${sku}${i}`, company: `${mp}_Brand`, sku, platform: mp.toLowerCase(), orderDate: '2026-07-10', orderId: `${mp}-${sku}-${i}`,
  meta: { 'Order-Id': `${mp}-${sku}-${i}`, [`${mp}_Status`]: status, [`${mp}_Sale`]: sale },
});
const ROWS = [
  row('Meesho', 'S1', 1, 'Delivered', 100), row('Meesho', 'S1', 2, 'Delivered', 100), row('Meesho', 'S1', 3, 'Delivered', 100), row('Meesho', 'S1', 4, 'Return', 100),
  row('Flipkart', 'S1', 1, 'Delivered', 300), row('Flipkart', 'S1', 2, 'Return', 300),
  row('Meesho', 'S2', 1, 'Delivered', 50), row('Meesho', 'S2', 2, 'Delivered', 50),
];
const cell = (r, h) => r.cells[h.id]?.raw;

test('the mode: its own when set, else Avg for a % and Sum for the rest', () => {
  assert.equal(combineOf({ format: 'pct' }), 'avg');
  assert.equal(combineOf({ format: 'money' }), 'sum');
  assert.equal(combineOf({ format: 'pct', combine: 'sum' }), 'sum');
  assert.equal(combineOf({ format: 'int', combine: 'avg' }), 'avg');
  assert.equal(combineOf({ format: 'int', combine: 'bogus' }), 'sum');
  assert.equal(combineValues('sum', [1, '', 2, null, '3']), 6);
  assert.equal(combineValues('avg', [10, '', 20]), 15); // a blank is left out, not a 0
  assert.equal(combineValues('avg', ['', null]), '');
  // the buttons: main headers holding a number only
  assert.equal(canCombine(ALL), true);
  assert.equal(canCombine(RATIO), true);
  assert.equal(canCombine(MS_ALL), false); // a marketplace's own header
  assert.equal(canCombine(STATUS), false); // text
  assert.equal(canCombine(ORDER), false);
});

test('a row with two marketplaces: each worked out on its own orders, then Sum / Avg', () => {
  const out = resolveTemplate({ headers: HEADERS, marketplaces: MARKETPLACES }, { canonicalRows: ROWS });
  const s1 = out.tableRows.find((r) => r.key === 'S1');
  // each marketplace's own header: its own orders only
  assert.equal(cell(s1, MS_ALL), 4);
  assert.equal(cell(s1, FL_ALL), 2);
  assert.equal(cell(s1, MS_PCT), 25);
  assert.equal(cell(s1, FL_PCT), 50);
  // the main headers
  assert.equal(cell(s1, ALL), 6); // Sum: 4 + 2
  assert.equal(cell(s1, RET), 2); // Sum: 1 + 1
  assert.equal(cell(s1, SALES), 1000); // Sum: 400 + 600
  assert.equal(cell(s1, PCT), 37.5); // Avg: (25 + 50) ÷ 2
  // a formula over the main headers reads the combined values
  assert.equal(cell(s1, RATIO), 33.333333); // 2 ÷ 6
  // a row with one marketplace: its own sub headers; another marketplace's are blank
  const s2 = out.tableRows.find((r) => r.key === 'S2');
  assert.equal(cell(s2, ALL), 2);
  assert.equal(cell(s2, PCT), 0);
  assert.equal(cell(s2, SALES), 100);
  assert.equal(cell(s2, FL_ALL), ''); // no Flipkart order here: blank, not a count of Meesho's
});

test('a row of one marketplace reads its own sub header — not another one’s 0', () => {
  // Flipkart's rows only: Meesho's COUNT / SUM come out 0 on them — a value —
  // and Meesho's sub header is listed first. The main header must still show
  // Flipkart's.
  const flipkart = ROWS.filter((r) => r.company.startsWith('Flipkart'));
  const out = resolveTemplate({ headers: HEADERS, marketplaces: MARKETPLACES }, { canonicalRows: flipkart });
  const [s1] = out.tableRows;
  assert.equal(cell(s1, PCT), 50);
  assert.equal(cell(s1, SALES), 600);
  assert.equal(cell(s1, ALL), 2);
  assert.equal(cell(s1, MS_ALL), '');
});

test('switching a header to Avg averages the marketplaces instead', () => {
  const headers = HEADERS.map((h) => (h.id === SALES.id ? { ...h, combine: 'avg' } : h));
  const out = resolveTemplate({ headers, marketplaces: MARKETPLACES }, { canonicalRows: ROWS });
  assert.equal(cell(out.tableRows.find((r) => r.key === 'S1'), SALES), 500); // (400 + 600) ÷ 2
});

test('the marketplace is read from the header names when the config has no marketplace list', () => {
  const out = resolveTemplate({ headers: HEADERS }, { canonicalRows: ROWS });
  const s1 = out.tableRows.find((r) => r.key === 'S1');
  assert.equal(cell(s1, ALL), 6);
  assert.equal(cell(s1, PCT), 37.5);
});

test('Total row and Title Card totals follow the same Sum / Avg', () => {
  const config = {
    headers: HEADERS,
    marketplaces: MARKETPLACES,
    titleCards: [{ id: 'tc', name: 'Return %', mainValue: { type: 'formula', formula: '[Return %]', format: 'pct' }, subValue: { type: 'formula', formula: '[All Orders]', format: 'int' } }],
  };
  const out = resolveTemplate(config, { canonicalRows: ROWS });
  // rows: S1 = 37.5%, S2 = 0% → Avg 18.75; orders 6 + 2 = 8
  assert.equal(out.titleCardValues.tc.main.raw, 18.75);
  assert.equal(out.titleCardValues.tc.sub.raw, 8);
  const totals = tableTotals(HEADERS, out.tableRows, [PCT.id, ALL.id, SALES.id]);
  assert.equal(totals[PCT.id].raw, 18.75);
  assert.equal(totals[ALL.id].raw, 8);
  assert.equal(totals[SALES.id].raw, 1100);
});

test('an Overview (one row per account) shows each marketplace’s own values', () => {
  const config = {
    headers: HEADERS,
    marketplaces: MARKETPLACES,
    overviewTabs: [{ id: 'ov', name: 'By SKU', hierarchyHeaderIds: [SKU.id], headerIds: [ALL.id, PCT.id, SALES.id] }],
  };
  const out = resolveTemplate(config, { canonicalRows: ROWS });
  const node = (sku, account) => out.overviews.ov.tree.find((n) => n.value === sku && n.key.includes(account));
  const fl = node('S1', 'flipkart');
  const ms = node('S1', 'meesho');
  assert.deepEqual([cell(fl, ALL), cell(fl, PCT), cell(fl, SALES)], [2, 50, 600]); // was 2, 0, 0 — Meesho's 0s won
  assert.deepEqual([cell(ms, ALL), cell(ms, PCT), cell(ms, SALES)], [4, 25, 400]);
});

test('a per-order formula whose main header is Avg: its Total row is the average of the rows', () => {
  const PL = { id: 'h_pl', name: 'Meesho_P&L', type: 'number' };
  const DISP = { id: 'h_disp', name: 'Meesho_Dispatch Order', type: 'number' };
  const MAIN = { id: 'h_ppo', name: 'P&L Per Order (Dispatched)', type: 'number', format: 'money', combine: 'avg' };
  const SUB = { id: 'h_ppo_m', name: 'Meesho_P&L Per Order (Dispatched)', type: 'formula', format: 'money', formula: '[Meesho_P&L]/[Meesho_Dispatch Order]', ...link('mp_meesho', 'h_ppo') };
  const rows = [
    { cells: { h_pl: { raw: 100 }, h_disp: { raw: 10 }, h_ppo_m: { raw: 10 } } },
    { cells: { h_pl: { raw: 300 }, h_disp: { raw: 10 }, h_ppo_m: { raw: 30 } } },
    { cells: { h_pl: { raw: 40 }, h_disp: { raw: 20 }, h_ppo_m: { raw: 2 } } },
  ];
  const headers = [PL, DISP, MAIN, SUB];
  assert.equal(tableTotals(headers, rows, [SUB.id])[SUB.id].raw, 14); // (10 + 30 + 2) / 3, not 440 / 40
  // Main header left on Sum: still the formula over the totals.
  const onSum = [PL, DISP, { ...MAIN, combine: 'sum' }, SUB];
  assert.equal(tableTotals(onSum, rows, [SUB.id])[SUB.id].raw, 11);
});

// Asked on 2026-12-28: a Total row shows at most 2 digits after the point.
test('Total row: at most 2 decimals; a tiny leftover is 0, never -0', async () => {
  const { roundTotal } = await import('../lib/profitLoss/precision.js');
  assert.equal(roundTotal(1234.5678), 1234.57);
  assert.equal(roundTotal(-0.00284), 0);
  assert.ok(Object.is(roundTotal(-0.00284), 0));
  assert.equal(roundTotal(12.5), 12.5);
  const h = { id: 'fees', name: 'Total MP Fees', type: 'number', format: 'money' };
  const rows = [{ cells: { fees: { raw: -0.00002 } } }, { cells: { fees: { raw: -0.00282 } } }];
  const t = tableTotals([h], rows, ['fees'])[h.id];
  assert.equal(t.raw, 0);
  assert.equal(t.display, '0');
  // Formulas reading TOTAL() keep the exact value.
  assert.equal(tableTotals([h], rows, ['fees'], null, { asAdded: true })[h.id].raw, -0.00284);
});
