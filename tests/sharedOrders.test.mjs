import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTemplate, resolveTransactionRows } from '../lib/profitLoss/resolveTemplate.js';
import { tableTotals } from '../lib/profitLoss/tableTotals.js';
import { withTotalRefsTree } from '../lib/profitLoss/totalRefs.js';
import { withFixedHeaders } from '../data/fixedHeaders.js';
import { makeEmptyGlobalConfig, makeHeader } from '../data/templateSchema.js';

const guard = (x) => `IF(COUNT([Account Name], "Meesho*") > 0, ${x}, 1/0)`;
const base = withFixedHeaders(makeEmptyGlobalConfig());
const f = (name, formula) => ({ ...makeHeader({ name, type: 'formula' }), formula });
const status = { ...makeHeader({ name: 'Order State', type: 'text' }), id: 'h_state' };
const sku = { ...makeHeader({ name: 'SKU', type: 'text' }), id: 'h_sku', primitive: 'sku' };
const all = f('M_All', guard('COUNTUNIQUE([Order-Id])'));
const cancelled = f('M_Cancelled', guard('COUNTUNIQUE([Order-Id], [Order State], "Cancelled")'));
const dispatch = f('M_Dispatch', '[M_All]-[M_Cancelled]');
const share = f('M_Share', '([M_Dispatch]*100)/TOTAL([M_Dispatch])');
const main = { ...makeHeader({ name: 'All Orders Main', type: 'number' }), fromHeaders: [all.id] };
const headers = [...base.headers, sku, status, all, cancelled, dispatch, share, main];
const size = headers.find((h) => h.fixedKey === 'size') || base.headers.find((h) => /^size$/i.test(h.name));
const shown = [size, all, cancelled, dispatch, share, main].filter(Boolean).map((h) => h.id);
const config = { ...base, headers, overviewTabs: [{ id: 'o', name: 'Meesho', hierarchyHeaderIds: [sku.id], headerIds: shown }] };

const row = (i, orderId, over = {}) => ({ rowId: `r${i}`, orderId, sku: 'S1', size: 'M', company: 'Meesho_A', qty: 1, ...over, meta: { 'Order-Id': orderId, 'Order State': 'Delivered', Size: over.size || 'M', ...over.meta } });
const rows = [
  row(1, 'O1'), row(2, 'O1', { size: 'L' }), // one order, two sizes
  row(3, 'O2'), row(4, 'O2', { company: 'Meesho_B' }), // one order, two accounts
  row(5, 'O3'),
  row(6, 'O4', { sku: 'S2' }), row(7, 'O4'), // two SKUs: counted once per SKU, like the Title Card
];
const raws = (list) => { const t = tableTotals(headers, list, shown); return [all, cancelled, dispatch, main].map((h) => t[h.id].raw); };

test('Overview Total row counts an order on two rows once, like the Title Card', () => {
  const out = resolveTemplate(config, { canonicalRows: rows });
  const tree = out.overviews.o.tree;
  const added = tree.reduce((s, n) => s + n.cells[all.id].raw, 0);
  assert.equal(added, 7); // the rows keep their own counts
  assert.equal(out.aggregate[all.name], 5);
  assert.deepEqual(raws(tree), [5, 0, 5, 5]);
  // only the rows left by a filter are looked at
  const mine = tree.filter((n) => n.company === 'Meesho_B');
  assert.equal(raws(mine)[0], 1);
  // the shares are still of the rows as added up: 100% in all
  const shares = withTotalRefsTree(headers, headers, tree).reduce((s, n) => s + n.cells[share.id].raw, 0);
  assert.ok(Math.abs(shares - 100) < 0.05, String(shares));
});

test('an order cancelled on one of its rows: Dispatch Order follows its parts', () => {
  const two = [row(1, 'O1'), row(2, 'O1', { size: 'L', meta: { 'Order State': 'Cancelled', Size: 'L' } }), row(3, 'O2')];
  const out = resolveTemplate(config, { canonicalRows: two });
  const card = [all, cancelled, dispatch].map((h) => out.aggregate[h.name]);
  assert.deepEqual(card, [2, 1, 1]);
  assert.deepEqual(raws(out.overviews.o.tree).slice(0, 3), card);
});

test('a normal tab\'s Total row does the same', () => {
  const { rows: list } = resolveTransactionRows(config, { canonicalRows: rows, everyRow: true, rowKeyIds: [] });
  assert.equal(list.reduce((s, r) => s + r.cells[all.id].raw, 0), 7);
  assert.deepEqual(raws(list), [5, 0, 5, 5]);
});
