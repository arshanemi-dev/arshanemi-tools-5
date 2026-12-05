import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEmptyGlobalConfig } from '../data/templateSchema.js';
import { withFixedHeaders } from '../data/fixedHeaders.js';
import { costsOncePerOrder } from '../lib/profitLoss/skuCosts.js';
import { computeProfitLoss } from '../lib/profitLoss/engine.js';
import { cellTotal, resolveTemplate, resolveTransactionRows } from '../lib/profitLoss/resolveTemplate.js';

// An order on 2 sheet rows — a payment and a later correction of it — is one
// order's cost, not two (lib/profitLoss/skuCosts.js costsOncePerOrder).

const COST = { cogs: 150, otherExpense: 10, masterSku: 'M1' };
const row = (orderId, extra = {}) => ({ rowId: `${orderId}-${Math.random()}`, orderId, sku: 'S1', company: 'Meesho_A', status: 'delivered', qty: 1, skuCost: { ...COST }, meta: {}, ...extra });

test('each order keeps its costs on one row: a came-back row first, else its first payment, else its first row', () => {
  const rows = [
    row('o1', { settlementDate: '2026-07-20' }), // a correction, paid later
    row('o1', { settlementDate: '2026-07-05' }), // the sale, paid first — keeps the cost
    row('o2', { status: 'delivered', settlementDate: '2026-07-01' }),
    row('o2', { status: 'return', settlementDate: '2026-07-09' }), // returned — the cost sits here and drops out
    row('o3'), // one row: as it was
    row(''), // no Order Id: as it was
  ];
  const out = costsOncePerOrder(rows);
  assert.equal(out[0].skuCost.cogs, undefined);
  assert.equal(out[0].costElsewhere, true);
  assert.equal(out[0].skuCost.masterSku, 'M1'); // the Master SKU is never touched
  assert.equal(out[1].skuCost.cogs, 150);
  assert.equal(out[2].skuCost.cogs, undefined);
  assert.equal(out[3].skuCost.cogs, 150);
  assert.equal(out[4], rows[4]);
  assert.equal(out[5], rows[5]);
  // the same order id in two accounts is two orders
  const two = [row('x'), row('x', { company: 'Meesho_B' })];
  assert.equal(costsOncePerOrder(two), two);
});

test('a cancelled row holds the cost before any other row — so "Dispatched Office Expense" takes it off', () => {
  // RTO, then Cancelled: the cost sits on the Cancelled row
  const rto = costsOncePerOrder([row('o1', { status: 'rto' }), row('o1', { status: 'cancelled' })]);
  assert.deepEqual(rto.map((r) => r.skuCost.otherExpense), [undefined, 10]);
  // Meesho's Orders file: its CANCELLED is in a column the row's own status
  // never read (both rows say delivered) — the template's Status says it
  const meta = (s) => ({ meta: { 'Reason for Credit Entry': s } });
  const rows = [row('o2', meta('DELIVERED')), row('o2', meta('CANCELLED'))];
  const cancelledOf = (r) => r.meta['Reason for Credit Entry'] === 'CANCELLED';
  assert.deepEqual(costsOncePerOrder(rows, { cancelledOf }).map((r) => r.skuCost.otherExpense), [undefined, 10]);
  assert.deepEqual(costsOncePerOrder(rows).map((r) => r.skuCost.otherExpense), [10, undefined]); // without it: the first row
});

test('a SKU with 6 orders, one of them on 2 rows, has 6 costs — in every table and in the engine', () => {
  const config = withFixedHeaders(makeEmptyGlobalConfig());
  const pc = config.headers.find((h) => h.fixedKey === 'cogs');
  const rows = [1, 2, 3, 4, 5, 6].map((n) => row(`o${n}`, { settlementDate: '2026-07-05' }));
  rows.push(row('o6', { settlementDate: '2026-07-21' })); // o6's correction
  const once = costsOncePerOrder(rows);
  // A row of several orders shows the cost per order (`raw`) and keeps the
  // orders' total in `total` (resolveTemplate perOrderCells).
  assert.equal(resolveTemplate(config, { canonicalRows: rows }).tableRows[0].cells[pc.id].total, 1050); // 7 costs — what it showed
  const sku = resolveTemplate(config, { canonicalRows: once }).tableRows[0].cells[pc.id];
  assert.deepEqual([sku.total, sku.orders, sku.raw], [900, 6, 150]); // 6 orders × 150 — 150 per order
  const perItem = resolveTransactionRows(config, { canonicalRows: once, everyRow: true, rowKeyIds: [] });
  assert.equal(perItem.rows.reduce((n, r) => n + (Number(cellTotal(r.cells[pc.id])) || 0), 0), 900);
  // The engine doesn't fall back to the SKU's default for the correction row either.
  const { skuRows } = computeProfitLoss(once, { skuCostMap: { S1: 150 }, ads: { mode: 'percent', value: 0 } });
  assert.equal(skuRows[0].productCost, 900);
});

test('a cost column worked out by a formula shows its value — no typing box; Product Cost and Product GST % are boxes', async () => {
  const { costFieldOf, fileRateOf } = await import('../lib/profitLoss/skuCosts.js');
  const gstIn = { id: 'g', name: 'Product GST In', type: 'number', fixedKey: 'costGst' };
  assert.equal(costFieldOf(gstIn), null); // Product GST In is shown as its value on every marketplace — never a box
  assert.equal(costFieldOf({ id: 'p', name: 'Product Cost', type: 'number', fixedKey: 'cogs' }), 'cogs'); // a cost you type still has its box
  assert.equal(costFieldOf({ id: 'r', name: 'Product GST %', type: 'number', fixedKey: 'gstPct' }), 'gstPct'); // the GST % is typed per SKU too
  assert.equal(costFieldOf({ ...gstIn, infoFormula: '([Product Cost]*[Product GST %])/100' }), null); // ← Meesho_Product GST In's formula
  assert.equal(costFieldOf({ ...gstIn, type: 'formula', formula: '[Product Cost]*0.05' }), null);
  assert.equal(fileRateOf('gstPct', { raw: 5 }), 5); // the file's rate — told in the box's tooltip while nothing is saved
  assert.equal(fileRateOf('gstPct', { raw: '' }), null);
  assert.equal(fileRateOf('costGst', { raw: 7.5, total: 30, orders: 4 }), 7.5); // a cost cell is per order — its total kept apart
  assert.equal(fileRateOf('masterSku', { raw: 'M1' }), null); // text has none
});
