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
  assert.ok(FILTER_RULES.myntra.rules.some(([name]) => /Seller Orders Report only/.test(name)));
  assert.ok(FILTER_RULES.myntra.rules.some(([name]) => /by the whole order/.test(name)));
  const rules = tabRules({ id: 't', name: 'Upload File & Cost Sheet' }, { headers: [], tabs: [], overviewTabs: [] });
  assert.ok(rules.some(([name]) => name === 'Myntra SKU lines'));
});

// Rule 2: Unsettled by the whole order — through the dashboard's own calculation.
const { runCalculationTask } = await import('../lib/profitLoss/calculationTasks.js');
const { withMyntraHeaders, withMyntraPaidOrders, MYNTRA_PAID_FLAG } = await import('../lib/profitLoss/myntraRules.js');
const { makeHeader, RESERVED_HEADER_IDS } = await import('../data/templateSchema.js');
const UNSETTLED = 'IF(COUNT([Account Name], "Myntra*") > 0, COUNTUNIQUE([Order-Id], [Transaction-Id], "=", [Myntra_Status], "C", [Myntra_Return Type], "="), 1/0)';

test('an order paid on another row is not unsettled; an unpaid one is; accounts apart', async () => {
  const text = (id, name, column) => ({ ...makeHeader({ name, type: 'text' }), id, mappedFrom: { sheetHeaders: [column] } });
  const config = {
    headers: [
      { ...makeHeader({ name: 'Account Name', type: 'text' }), id: 'acc', fixedKey: 'accountName' },
      text(RESERVED_HEADER_IDS.orderId, 'Order-Id', 'seller order id'), text(RESERVED_HEADER_IDS.transactionId, 'Transaction-Id', 'NEFT_Ref'),
      text('st', 'Myntra_Status', 'order status'), text('rt', 'Myntra_Return Type', 'type'),
      { ...makeHeader({ name: 'Myntra_Unsettled Order', type: 'formula' }), id: 'uo', format: 'int', formula: UNSETTLED },
    ],
    titleCards: [{ id: 'card', name: 'Unsettled', mainValue: { formula: '[Myntra_Unsettled Order]', format: 'int' } }],
    tabs: [{ id: 't', name: 'T', headerIds: ['uo'], titleCardIds: ['card'], graphIds: [] }], overviewTabs: [], graphs: [],
  };
  const line = (id, meta, company = 'Myntra_A') => ({ ...row(id, 'S1', { 'seller order id': id, ...meta }, company), rowId: `${company}${id}${meta.NEFT_Ref || ''}`, orderDate: '2026-10-05', fees: {}, taxes: {}, qty: 1, status: 'delivered' });
  const rows = [
    line('PAID', { 'order status': 'C' }), line('PAID', { NEFT_Ref: 'N1' }), // its payment is a row of its own
    line('OPEN', { 'order status': 'C' }), line('CANCELLED', { 'order status': 'F' }),
    line('PAID', { 'order status': 'C' }, 'Myntra_B'), // the same id in another account, not paid there
  ];
  const { resolved } = await runCalculationTask('view', { config, rows, skuCosts: {}, activeTabId: 't', options: {} });
  // Line by line: only OPEN, and PAID in the account it is not paid in.
  const lines = resolved.tableRows.filter((r) => r.cells.uo.raw === 1).map((r) => `${r.company} ${r.cells[RESERVED_HEADER_IDS.orderId].raw}`);
  assert.deepEqual(lines.sort(), ['Myntra_A OPEN', 'Myntra_B PAID']);
  assert.equal(Number(resolved.titleCardValues.card.main.raw), 2);
});

test('only Myntra’s Unsettled headers change, and nothing is added twice', () => {
  const cfg = { headers: [{ id: 'a', name: 'Myntra_Unsettled Order', formula: UNSETTLED }, { id: 'b', name: 'Flipkart_Unsettled Order', formula: UNSETTLED }] };
  const out = withMyntraHeaders(cfg);
  assert.match(out.headers[0].formula, /\[Transaction-Id\], "=", \[Myntra Paid Order\], "=", \[Myntra_Status\], "C"/);
  assert.equal(out.headers[1].formula, UNSETTLED);
  assert.equal(out.headers.filter((h) => h.id === MYNTRA_PAID_FLAG.id).length, 1);
  assert.equal(withMyntraHeaders(out), out);
  const other = [row('1', 'S', {}, 'Flipkart_A')];
  assert.equal(withMyntraPaidOrders(other, { orderIdOf: (r) => r.orderId, txnOf: () => 'N' }), other);
});
