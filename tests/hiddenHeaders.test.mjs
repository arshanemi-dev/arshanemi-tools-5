import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTemplate } from '../lib/profitLoss/resolveTemplate.js';
import { withTotalRefsTree } from '../lib/profitLoss/totalRefs.js';
import { withContributionsTree } from '../lib/profitLoss/contribution.js';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';

// Shown or hidden is only what's on screen: an Overview's formulas read, and
// TOTAL(), headers that aren't columns of that tab; a mapped column follows
// its sub header through the TOTAL() step; a "Contribution" header whose own
// formula already takes a share of a TOTAL() isn't divided a second time.

const ORDER = { id: RESERVED_HEADER_IDS.orderId, name: 'Order Id', type: 'text' };
const SKU = { id: 'h_sku', name: 'SKU', type: 'text', primitive: 'sku' };
const STATUS = { id: 'h_ms_status', name: '&MS Status', type: 'text' };
const MS_ALL = { id: 'h_ms_all', name: '&MS All Orders', type: 'formula', groupId: 'grp_ms', formula: 'COUNT([Order Id])' };
const MS_CANCEL = { id: 'h_ms_can', name: '&MS Cancelled', type: 'formula', groupId: 'grp_ms', formula: 'COUNT([&MS Status], "Cancelled")' };
const MS_DISPATCH = { id: 'h_ms_dis', name: '&MS Dispatch Order', type: 'formula', groupId: 'grp_ms', formula: '[&MS All Orders]-[&MS Cancelled]' };
// In a category, "Contribution" in its name, and its own TOTAL() share.
const MS_SHARE = { id: 'h_ms_share', name: '&MS Dispatch Contribution %', type: 'formula', format: 'pct', groupId: 'grp_ms', formula: '([&MS Dispatch Order]*100)/TOTAL([&MS All Orders])' };
const SHARE = { id: 'h_share', name: 'Dispatch Contribution %', type: 'number', format: 'pct', fromHeaders: [MS_SHARE.id] };
const DISPATCH = { id: 'h_dis', name: 'Dispatch Order', type: 'number', fromHeaders: [MS_DISPATCH.id] };
const HEADERS = [SKU, ORDER, STATUS, MS_ALL, MS_CANCEL, MS_DISPATCH, MS_SHARE, SHARE, DISPATCH];

// S1: 10 orders, 1 Cancelled → 9 dispatched. S2: 5 orders → 5. 15 orders in all.
const order = (sku, i, status) => ({ rowId: `${sku}${i}`, company: 'Meesho_A', sku, platform: 'meesho', orderDate: '2026-11-10', orderId: `${sku}-${i}`, meta: { 'Order Id': `${sku}-${i}`, '&MS Status': status } });
const rows = [
  ...Array.from({ length: 10 }, (_, i) => order('S1', i, i === 0 ? 'Cancelled' : 'Delivered')),
  ...Array.from({ length: 5 }, (_, i) => order('S2', i, 'Delivered')),
];

// The Overview table's own steps, as OverviewTreeTable runs them.
function overview(shownIds) {
  const config = { headers: HEADERS, overviewTabs: [{ id: 'ov', name: 'Ov', hierarchyHeaderIds: [SKU.id], headerIds: shownIds }] };
  const entry = resolveTemplate(config, { canonicalRows: rows }).overviews.ov;
  const tree = withContributionsTree(HEADERS, entry.headers, withTotalRefsTree(HEADERS, entry.headers, entry.tree, null), null);
  return { entry, bySku: Object.fromEntries(tree.map((n) => [n.value, n.cells])) };
}

test('TOTAL() of a header that is not a column of the tab still works', () => {
  const { entry, bySku } = overview([MS_SHARE.id, DISPATCH.id]); // &MS All Orders is not a column
  assert.deepEqual(entry.headers.map((h) => h.name), ['&MS Dispatch Contribution %', 'Dispatch Order']);
  assert.ok(entry.hiddenHeaders.some((h) => h.id === MS_ALL.id), '&MS All Orders worked out, hidden');
  assert.equal(bySku.S1[MS_SHARE.id].raw, 60); // 9 × 100 ÷ 15 — was blank
  assert.equal(bySku.S2[MS_SHARE.id].raw, 33.333333);
  assert.equal(bySku.S1[MS_SHARE.id].display, '60%');
});

test('a mapped column follows its sub header through TOTAL(), shown or not', () => {
  const hidden = overview([SHARE.id, DISPATCH.id]); // only the mapped one is a column
  assert.equal(hidden.bySku.S1[SHARE.id].raw, 60); // was the row's own 9 ÷ 10 stand-in
  assert.equal(hidden.bySku.S2[SHARE.id].raw, 33.333333);
  const both = overview([MS_SHARE.id, SHARE.id]);
  for (const sku of ['S1', 'S2']) assert.equal(both.bySku[sku][SHARE.id].raw, both.bySku[sku][MS_SHARE.id].raw, sku);
});

test('a Contribution header whose formula already uses TOTAL() is not divided again', () => {
  const { bySku } = overview([MS_SHARE.id]);
  assert.equal(bySku.S1[MS_SHARE.id].raw, 60); // not 60 × 100 ÷ (60 + 33.33)
});
