import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEmptyGlobalConfig, makeHeader } from '../data/templateSchema.js';
import { ORDER_COST_KEYS, SKU_COST_FIELDS, withFixedHeaders } from '../data/fixedHeaders.js';
import { costFieldOf, costsOncePerOrder, skuCostFieldFor } from '../lib/profitLoss/skuCosts.js';
import { resolveTemplate, resolveTransactionRows } from '../lib/profitLoss/resolveTemplate.js';
import { tableTotals } from '../lib/profitLoss/tableTotals.js';
import { packRows, unpackRows } from '../lib/profitLoss/packedRows.js';
import { tabExportView } from '../lib/profitLoss/exportView.js';

// Upload File & Cost Sheet: Product GST % is typed per SKU like the costs,
// and a row standing for several orders shows a cost per order (158 → Final
// Product Cost 165.9 at 5%), with the orders' total where the row opens into
// them, in the Total row and in the Title Cards.

const FINAL = '(([Product Cost]*[Product GST %])/100)+[Product Cost]'; // the admins' own formula
function setup({ gstFromFile = false } = {}) {
  // A config saved before Product GST % was built in…
  let config = makeEmptyGlobalConfig();
  config = { ...config, headers: config.headers.filter((h) => h.fixedKey !== 'gstPct') };
  // …with the "Product GST %" Our Header the admins made, mapped from Meesho's file.
  const sub = { ...makeHeader({ name: 'Meesho_Product GST %', type: 'number' }), id: 'ms_gst', format: 'pct', mappedFrom: { sheetHeader: 'Product GST %' } };
  const gst = { ...makeHeader({ name: 'Product GST %', type: 'number' }), id: 'our_gst', format: 'money', fromHeaders: gstFromFile ? ['ms_gst'] : [] };
  config = { ...config, headers: [...config.headers, gst, ...(gstFromFile ? [sub] : [])] };
  config = withFixedHeaders(config);
  config = { ...config, headers: config.headers.map((h) => (h.fixedKey === 'finalCost' ? { ...h, type: 'formula', formula: FINAL } : h)) };
  const byKey = (k) => config.headers.find((h) => h.fixedKey === k);
  return { config, pc: byKey('cogs'), gst: byKey('gstPct'), final: byKey('finalCost'), office: byKey('otherExpense') };
}
// 7 orders of S1, each priced 158 + 5% GST, office expense 10.
const orders = (n = 7, cost = { cogs: 158, gstPct: 5, otherExpense: 10 }) => Array.from({ length: n }, (_, i) => ({
  rowId: `r${i}`, orderId: `o${i}`, sku: 'S1', company: 'Meesho_A', status: 'delivered', qty: 1, orderDate: '2026-07-10',
  skuCost: { ...cost }, meta: { 'Order-Id': `o${i}`, 'Product GST %': 18 },
}));

test('Product GST % is a SKU field: shown as its value (no box), a column of the SKU Cost sheet', () => {
  const { config, gst } = setup();
  assert.equal(gst.id, 'our_gst'); // the admins' header, adopted in place
  assert.equal(gst.reserved, true);
  assert.equal(gst.format, 'pct'); // a rate
  assert.equal(costFieldOf(gst), null); // its value on every SKU row — not a box to type into
  assert.ok(SKU_COST_FIELDS.some((f) => f.key === 'gstPct'));
  assert.ok(!ORDER_COST_KEYS.includes('gstPct')); // a rate, not one order's money
  assert.equal(skuCostFieldFor('Product GST %'), 'gstPct');
  assert.equal(skuCostFieldFor('GST Rate'), 'gstPct');
  assert.equal(config.headers.filter((h) => h.name === 'Product GST %').length, 1);
});

test('a typed GST % wins over the marketplace file’s; with none typed, the file’s is read', () => {
  const { config, gst } = setup({ gstFromFile: true });
  const typed = resolveTransactionRows(config, { canonicalRows: orders(2), everyRow: true, rowKeyIds: [] }).rows[0];
  assert.equal(typed.cells[gst.id].raw, 5);
  const fromFile = resolveTransactionRows(config, { canonicalRows: orders(2, { cogs: 158 }), everyRow: true, rowKeyIds: [] }).rows[0];
  assert.equal(fromFile.cells[gst.id].raw, 18); // Meesho's Product GST % column
});

test('every row of an order keeps its GST % — only the money is kept once per order', () => {
  const rows = [...orders(1), { ...orders(1)[0], rowId: 'r0b', settlementDate: '2026-07-20' }];
  const once = costsOncePerOrder(rows);
  assert.equal(once.filter((r) => r.skuCost.gstPct === 5).length, 2);
  assert.equal(once.filter((r) => r.skuCost.cogs === 158).length, 1);
});

test('Upload File & Cost Sheet: one row of 7 orders shows 158 and 165.9 per order, 1106 and 1161.3 in total', () => {
  const { config, pc, final, office, gst } = setup();
  const res = resolveTransactionRows(config, { canonicalRows: orders(), everyRow: true, rowKeyIds: [] });
  assert.equal(res.rows.length, 1);
  const [row] = res.rows;
  assert.deepEqual([row.cells[pc.id].raw, row.cells[pc.id].total, row.cells[pc.id].orders], [158, 1106, 7]);
  assert.equal(row.cells[final.id].raw, 165.9); // was 1161.3
  assert.equal(row.cells[final.id].total, 1161.3);
  assert.match(row.cells[final.id].display, /165\.9/);
  assert.match(row.cells[final.id].totalDisplay, /1,?161\.3/);
  assert.equal(row.cells[office.id].raw, 10);
  assert.equal(row.cells[gst.id].raw, 5); // a rate: the same either way, no total
  assert.equal(row.cells[gst.id].total, undefined);
  // the Total row adds up the orders
  const totals = tableTotals(config.headers, res.rows, [pc.id, final.id, office.id]);
  assert.equal(totals[pc.id].raw, 1106);
  assert.equal(totals[final.id].raw, 1161.3);
  assert.equal(totals[office.id].raw, 70);
  // through the worker's packing and back
  const back = unpackRows(packRows(res)).rows[0];
  assert.deepEqual([back.cells[final.id].raw, back.cells[final.id].total, back.cells[final.id].totalDisplay], [165.9, 1161.3, row.cells[final.id].totalDisplay]);
  assert.equal(back.cells[gst.id].total, undefined);
  // one order on its own: nothing to split
  const one = resolveTransactionRows(config, { canonicalRows: orders(1), everyRow: true, rowKeyIds: [] }).rows[0];
  assert.equal(one.cells[final.id].raw, 165.9);
  assert.equal(one.cells[final.id].total, undefined);
});

test('formulas and Title Cards still take the cost of every order', () => {
  const base = setup();
  const check = { ...makeHeader({ name: 'Cost Check', type: 'formula' }), formula: '[Product Cost]*1' };
  const config = {
    ...base.config,
    headers: [...base.config.headers, check],
    titleCards: [{ id: 'tc', name: 'Final Cost', mainValue: { type: 'formula', formula: '[Final Product Cost]', format: 'money' }, subValue: { type: 'formula', formula: '[Product Cost]', format: 'money' } }],
  };
  const out = resolveTemplate(config, { canonicalRows: orders() });
  const [row] = out.tableRows;
  assert.equal(row.cells[check.id].raw, 1106); // a formula reading Product Cost: all 7 orders
  assert.equal(row.cells[base.final.id].raw, 165.9);
  assert.equal(out.aggregate['Final Product Cost'], 1161.3);
  assert.equal(out.titleCardValues.tc.main.raw, 1161.3);
  assert.equal(out.titleCardValues.tc.sub.raw, 1106);
});

test('an Overview: a row that opens into its orders shows the total, each order its own cost', () => {
  const { config, final } = setup();
  const orderId = config.headers.find((h) => h.id === 'hdr_order_id');
  const sku = { ...makeHeader({ name: 'SKU', type: 'text' }), id: 'h_sku', primitive: 'sku' };
  const cfg = { ...config, headers: [...config.headers, sku], overviewTabs: [{ id: 'ov', name: 'Costs', hierarchyHeaderIds: [sku.id, orderId.id], headerIds: [final.id] }] };
  const out = resolveTemplate(cfg, { canonicalRows: orders() });
  const [node] = out.overviews.ov.tree;
  assert.equal(node.children.length, 7);
  assert.equal(node.cells[final.id].raw, 165.9);
  assert.equal(node.cells[final.id].total, 1161.3); // what the table shows on this row (it has children)
  assert.equal(node.children[0].cells[final.id].raw, 165.9);
  assert.equal(node.children[0].cells[final.id].total, undefined);
  // the download shows the same: the total on the row that opens, per order under it
  const view = tabExportView({ tab: { id: 'ov', name: 'Costs' }, isOverview: true, source: out, config: cfg });
  assert.match(view.table.rows[0][2], /1,?161\.3/);
  assert.match(view.table.rows[1][2], /165\.9/);
});
