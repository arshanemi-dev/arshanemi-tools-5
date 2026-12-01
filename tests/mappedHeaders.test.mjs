import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTemplate, resolveTransactionRows } from '../lib/profitLoss/resolveTemplate.js';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';

// A Number header mapped from other Our Headers (`fromHeaders`) shows the
// value of the header it is mapped to — not each sheet row's value of it
// added up. A % worked out on one order alone is 100 or 0, so adding rows up
// turned 2 returns into "200%" next to the 22.22% of the header it maps to.

const ORDER = { id: RESERVED_HEADER_IDS.orderId, name: 'Order Id', type: 'text' };
const SKU = { id: 'h_sku', name: 'SKU', type: 'text', primitive: 'sku' };
const STATUS = { id: 'h_ms_status', name: '&MS Status', type: 'text' };
const MS_RETURN = { id: 'h_ms_ret', name: '&MS Customer Return', type: 'formula', formula: 'COUNT([&MS Status], "Return")' };
const MS_ALL = { id: 'h_ms_all', name: '&MS All Orders', type: 'formula', formula: 'COUNT([Order Id])' };
const MS_CANCEL = { id: 'h_ms_can', name: '&MS Cancelled', type: 'formula', formula: 'COUNT([&MS Status], "Cancelled")' };
const MS_DISPATCH = { id: 'h_ms_dis', name: '&MS Dispatch Order', type: 'formula', formula: '[&MS All Orders]-[&MS Cancelled]' };
const MS_PCT = { id: 'h_ms_pct', name: '&MS Dispatch Cust Return %', type: 'formula', format: 'pct', formula: '([&MS Customer Return]*100)/[&MS Dispatch Order]' };
// Another marketplace's sub headers: plain Numbers this marketplace doesn't fill.
const FL_PCT = { id: 'h_fl_pct', name: '&FL Dispatch Cust Return %', type: 'number', format: 'pct' };
const FL_RETURN = { id: 'h_fl_ret', name: '&FL Customer Return', type: 'number' };
// The shared headers, mapped from the marketplaces' sub headers.
const PCT = { id: 'h_pct', name: 'Dispatch to Cust Return %', type: 'number', format: 'pct', fromHeaders: [FL_PCT.id, MS_PCT.id] };
const RETURN = { id: 'h_ret', name: 'Customer Return', type: 'number', fromHeaders: [MS_RETURN.id, FL_RETURN.id] };
// A formula reading the mapped % — it must get the copied value, not the sum.
const DOUBLE = { id: 'h_dbl', name: 'Twice', type: 'formula', formula: '[Dispatch to Cust Return %]*2' };
// A plain Number source: adding its rows up is its value — unchanged.
const QTY = { id: 'h_qty', name: 'Qty', type: 'number' };
const MS_QTY = { id: 'h_ms_qty', name: '&MS Qty', type: 'number' };
const QTY_MAPPED = { ...QTY, fromHeaders: [MS_QTY.id] };

const HEADERS = [SKU, ORDER, STATUS, MS_RETURN, MS_ALL, MS_CANCEL, MS_DISPATCH, MS_PCT, FL_PCT, FL_RETURN, PCT, RETURN, DOUBLE, MS_QTY, QTY_MAPPED];

// SKU S1: 10 orders — 1 Cancelled, 2 Return, 7 Delivered → 9 dispatched, 2 ÷ 9 = 22.22%.
const statuses = ['Cancelled', 'Return', 'Return', 'Delivered', 'Delivered', 'Delivered', 'Delivered', 'Delivered', 'Delivered', 'Delivered'];
const rows = statuses.map((s, i) => ({
  rowId: `r${i}`, company: 'Meesho_A', sku: 'S1', platform: 'meesho', orderDate: '2026-11-10', orderId: `O${i}`,
  meta: { 'Order Id': `O${i}`, '&MS Status': s, '&MS Qty': 2 },
}));
const cell = (r, h) => r.cells[h.id]?.raw;

test('a mapped Number header shows the % of the Formula header it maps to, not the rows added up', () => {
  const config = { headers: HEADERS, overviewTabs: [{ id: 'ov', name: 'Ov', hierarchyHeaderIds: [SKU.id], headerIds: [PCT.id, MS_PCT.id, RETURN.id, DOUBLE.id, QTY_MAPPED.id] }] };
  const out = resolveTemplate(config, { canonicalRows: rows });

  const [row] = out.tableRows; // the SKU table
  assert.equal(cell(row, MS_PCT), 22.222222); // worked out to 6 digits (precision.js)
  assert.equal(cell(row, PCT), 22.222222); // was 200 (2 returns × 100)
  assert.equal(row.cells[PCT.id].display, '22.222%'); // shown with 3
  assert.equal(cell(row, DOUBLE), 44.444444); // a formula reading it gets the copied value
  assert.equal(cell(row, RETURN), 2); // a count: the same either way
  assert.equal(cell(row, QTY_MAPPED), 20); // a plain Number source: still added up

  const [node] = out.overviews.ov.tree; // an Overview row
  assert.equal(cell(node, PCT), cell(node, MS_PCT));
  assert.equal(cell(node, PCT), 22.222222);
  assert.equal(cell(node, RETURN), 2);
  assert.equal(cell(node, QTY_MAPPED), 20);
});

test('the normal tabs show the same per-row value as the header mapped to', () => {
  const res = resolveTransactionRows({ headers: HEADERS }, { canonicalRows: rows, everyRow: true });
  for (const r of res.rows) assert.equal(cell(r, PCT), cell(r, MS_PCT), `order ${cell(r, ORDER)}`);
  const returned = res.rows.find((r) => cell(r, ORDER) === 'O1');
  assert.equal(cell(returned, PCT), 100); // one returned order on its own: 1 of 1
});

test('rows taking the value from different sub headers are still added up', () => {
  // &FL first: the Flipkart row fills &FL Customer Return itself, the Meesho
  // rows (no &FL value) fall through to &MS Customer Return — two sources in
  // one group: added up, as before. (With &MS first, a COUNT's 0 is a value
  // on a Flipkart row too, so every row would take &MS — "first with a value".)
  const FL_FIRST = { id: 'h_ret_fl', name: 'Customer Return FL first', type: 'number', fromHeaders: [FL_RETURN.id, MS_RETURN.id] };
  const mixed = [...rows, { rowId: 'f1', company: 'Flipkart_A', sku: 'S1', platform: 'flipkart', orderDate: '2026-11-10', orderId: 'F1', meta: { 'Order Id': 'F1', '&FL Customer Return': 3 } }];
  const out = resolveTemplate({ headers: [...HEADERS, FL_FIRST] }, { canonicalRows: mixed });
  assert.equal(cell(out.tableRows[0], FL_FIRST), 5); // 2 Meesho returns + 3 from the Flipkart row
});
