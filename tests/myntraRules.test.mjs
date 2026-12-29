import test from 'node:test';
import assert from 'node:assert/strict';
import { isMyntraRow, myntraUploadRows } from '../lib/profitLoss/myntraRules.js';
import { mergeUploadsAcrossSlots } from '../lib/profitLoss/mergeRows.js';
import { autoSize } from '../lib/profitLoss/rowIdentity.js';
import { FILTER_RULES, tabRules } from '../lib/profitLoss/rulesInfo.js';

const row = (orderId, sku, meta = {}, company = 'Myntra_A') => ({ orderId, sku, company, platform: 'myntra', meta });

test('Upload tab: Myntra rows with no Size are left out, other marketplaces stay', () => {
  const rows = [row('1', 'S1', { size: 'L' }), row('2', 'S1'), row('3', ''), row('4', 'S2', {}, 'Flipkart_A'), row('5', 'S3', {}, 'Meesho_A')];
  assert.deepEqual(myntraUploadRows(rows, { sizeOf: autoSize }).map((r) => r.orderId), ['1', '4', '5']);
  const all = [rows[0], rows[3]];
  assert.equal(myntraUploadRows(all, { sizeOf: autoSize }), all);
  assert.equal(myntraUploadRows(rows), rows);
  assert.equal(isMyntraRow({ platform: 'Myntra' }), true);
  assert.equal(isMyntraRow({ company: 'Meesho_A', platform: 'myntra' }), false);
});

test('a return joined with its order keeps its line; one from an earlier month makes none', () => {
  const merged = mergeUploadsAcrossSlots([
    { slotId: 'orders', rows: [row('A', 'S1', { size: 'S', 'order status': 'C' })] },
    { slotId: 'returns', rows: [row('A', 'S1', { type: 'RETURN' }), row('OLD', 'S9', { type: 'RETURN' })] },
  ]);
  assert.deepEqual(myntraUploadRows(merged, { sizeOf: autoSize }).map((r) => [r.sku, autoSize(r)]), [['S1', 'S']]);
});

test('the rule is on the Rules page and on the Upload tab’s rules', () => {
  assert.match(FILTER_RULES.myntra.rules[0][1], /Seller Orders Report only/);
  const rules = tabRules({ id: 't', name: 'Upload File & Cost Sheet' }, { headers: [], tabs: [], overviewTabs: [] });
  assert.ok(rules.some(([name]) => name === 'Myntra SKU lines'));
});
