import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHeader, RESERVED_HEADER_IDS } from '../data/templateSchema.js';
import { guessMapping } from '../data/platforms/manual.js';
import { getPlatform } from '../data/platforms/index.js';
import { STATUS } from '../data/platforms/canonical.js';
import { ingestWorkbook } from '../lib/profitLoss/ingest.js';
import { isNonOrderRow, nonOrderIds, NON_ORDER_PREFIX } from '../lib/profitLoss/nonOrderRows.js';
import { filterDateOf, readHeaderFromRow, resolveTransactionRows } from '../lib/profitLoss/resolveTemplate.js';
import { buildExtractedRowsPayload } from '../lib/profitLoss/rowsPayload.js';

// Money that belongs to no order (Flipkart's Ads / Storage_Recall /
// Non_Order_SPF sheets) is kept at upload when the template reads it — and
// never counted as an order. Plus: Meesho's Orders file status and Myntra's
// return report dates, which the manual mapper did not read.

// ── nonOrderIds ───────────────────────────────────────────────────────────

test('a non-order line\'s id is the same every upload, whatever order its columns come in', () => {
  const a = nonOrderIds('Ads', [{ 'NEFT ID': 'N1', 'Settlement Value (Rs.)': -500 }]);
  const b = nonOrderIds('Ads', [{ 'Settlement Value (Rs.)': -500, 'NEFT ID': 'N1' }]);
  assert.deepEqual(a, b);
  assert.ok(a[0].startsWith(NON_ORDER_PREFIX));
  // Another sheet, or another line, is another id.
  assert.notEqual(nonOrderIds('Storage_Recall', [{ 'NEFT ID': 'N1', 'Settlement Value (Rs.)': -500 }])[0], a[0]);
  assert.notEqual(nonOrderIds('Ads', [{ 'NEFT ID': 'N1', 'Settlement Value (Rs.)': -501 }])[0], a[0]);
});

test('two identical lines are told apart; an empty line gets no id', () => {
  const line = { 'NEFT ID': 'N1', 'Settlement Value (Rs.)': -500 };
  const ids = nonOrderIds('Ads', [line, { ...line }, { 'NEFT ID': '', 'Settlement Value (Rs.)': null }]);
  assert.equal(ids[1], `${ids[0]}#2`);
  assert.equal(ids[2], null);
  // A longer report with the same first lines keeps their ids.
  assert.deepEqual(nonOrderIds('Ads', [line, { ...line }, { 'NEFT ID': 'N2', 'Settlement Value (Rs.)': -9 }]).slice(0, 2), ids.slice(0, 2));
});

// ── upload ────────────────────────────────────────────────────────────────

const SLOT = 'slot_fk';
const src = (sheet, column) => ({ src: `${SLOT}::${sheet}`, column, slot: SLOT, sheet });
const mapped = (...cols) => ({ sources: cols.map(([sheet, column]) => src(sheet, column)), exact: true, sheetHeaders: cols.map(([, c]) => c) });
const orderIdH = { ...makeHeader({ name: 'Order-Id', type: 'text', source: 'manual' }), id: RESERVED_HEADER_IDS.orderId, mappedFrom: mapped(['Orders', 'Order item ID']) };
const txnH = { ...makeHeader({ name: 'Transaction-Id', type: 'text', source: 'manual' }), id: RESERVED_HEADER_IDS.transactionId, mappedFrom: mapped(['Orders', 'NEFT ID'], ['Ads', 'NEFT ID']) };
const settleOrdersOnly = { ...makeHeader({ name: 'Settlement', type: 'number', source: 'manual' }), mappedFrom: mapped(['Orders', 'Bank Settlement Value (Rs.)']) };
const settleBoth = { ...settleOrdersOnly, mappedFrom: mapped(['Orders', 'Bank Settlement Value (Rs.)'], ['Ads', 'Settlement Value (Rs.)']) };

const workbook = (adsSheet = 'Ads') => ({
  fileName: 'settled_transactions.xlsx',
  sheetNames: ['Orders', adsSheet],
  byTab: {
    Orders: {
      headerRow: ['NEFT ID', 'Order item ID', 'Seller SKU', 'Bank Settlement Value (Rs.)'],
      rows: [
        { 'NEFT ID': 'N1', 'Order item ID': 'O1', 'Seller SKU': 'S1', 'Bank Settlement Value (Rs.)': 300 },
        { 'NEFT ID': 'N1', 'Order item ID': 'O2', 'Seller SKU': 'S2', 'Bank Settlement Value (Rs.)': 200 },
      ],
    },
    [adsSheet]: {
      headerRow: ['NEFT ID', 'Wallet Topup Date', 'Settlement Value (Rs.)'],
      rows: [
        { 'NEFT ID': 'N1', 'Wallet Topup Date': '2026-11-03', 'Settlement Value (Rs.)': -100 },
        { 'NEFT ID': 'N1', 'Wallet Topup Date': '2026-11-03', 'Settlement Value (Rs.)': -100 },
      ],
    },
  },
});
const slotDef = (adsSheet = 'Ads') => ({ id: SLOT, sheets: [{ name: 'Orders', include: true }, { name: adsSheet, include: true }] });
const ingest = (headers, { company = 'Flipkart_B', adsSheet = 'Ads' } = {}) => {
  const wb = workbook(adsSheet);
  return ingestWorkbook(wb, { slotDef: slotDef(adsSheet), config: { headers }, tag: { brand: 'B', company }, fileName: wb.fileName });
};
const rowsOf = (res, sheet) => res.parts.find((p) => p.sheetName === sheet).rows;

test('a sheet with no Order Id whose money the template reads keeps its lines', () => {
  const res = ingest([orderIdH, txnH, settleBoth]);
  assert.equal(res.ok, true);
  const ads = rowsOf(res, 'Ads');
  assert.equal(ads.length, 2); // the same line twice — both kept
  assert.ok(ads.every(isNonOrderRow));
  assert.equal(new Set(ads.map((r) => r.orderId)).size, 2);
  assert.ok(ads.every((r) => !Object.keys(r.meta).some((k) => k.includes('nonOrderLine')))); // the helper column is gone
  assert.deepEqual(rowsOf(res, 'Orders').map((r) => r.orderId), ['O1', 'O2']); // order rows as before
});

test('a sheet the template reads no money from brings no lines, as before', () => {
  assert.equal(rowsOf(ingest([orderIdH, txnH, settleOrdersOnly]), 'Ads').length, 0);
});

test('the Meesho Payment file\'s ads tab is a sheet like any other — its money read is kept as its own lines (no ads shared onto orders since 2026-12-17)', () => {
  const res = ingest([orderIdH, txnH, { ...settleBoth, mappedFrom: mapped(['Orders', 'Bank Settlement Value (Rs.)'], ['Ads Cost', 'Settlement Value (Rs.)']) }], { company: 'Meesho_B', adsSheet: 'Ads Cost' });
  assert.ok(rowsOf(res, 'Ads Cost').length > 0);
  assert.ok(rowsOf(res, 'Ads Cost').every(isNonOrderRow));
});

test('a non-order line reads its money, a blank Order-Id, and is saved under its own id', () => {
  const res = ingest([orderIdH, txnH, settleBoth]);
  const [ad] = rowsOf(res, 'Ads');
  assert.equal(readHeaderFromRow(orderIdH, ad), undefined); // never counted as an order
  assert.equal(readHeaderFromRow(settleBoth, ad), -100);
  assert.equal(readHeaderFromRow(txnH, ad), 'N1');

  const all = res.parts.flatMap((p) => p.rows);
  const payload = buildExtractedRowsPayload(all, orderIdH, txnH);
  assert.equal(payload.length, 4);
  assert.equal(new Set(payload.map((e) => e.rowKey)).size, 4);
  const saved = payload.filter((e) => isNonOrderRow({ orderId: e.orderId }));
  assert.equal(saved.length, 2);
  assert.deepEqual(payload.filter((e) => !isNonOrderRow({ orderId: e.orderId })).map((e) => e.orderId).sort(), ['O1', 'O2']);
});

// ── date range ────────────────────────────────────────────────────────────

test('a row is filtered by its Order Date, else the date it was paid', () => {
  assert.equal(filterDateOf({ orderDate: '2026-10-01', settlementDate: '2026-11-05' }), '2026-10-01');
  assert.equal(filterDateOf({ orderDate: null, settlementDate: '2026-11-05' }), '2026-11-05');
  assert.equal(filterDateOf({}), null);

  const base = { sku: 'S1', company: 'Flipkart_B', status: 'delivered', qty: 1, meta: {} };
  const rows = [
    { ...base, rowId: 'a', orderId: 'A', orderDate: '2026-11-02', meta: { 'Order item ID': 'A' } },
    { ...base, rowId: 'b', orderId: 'B', settlementDate: '2026-10-02', meta: { 'Order item ID': 'B' } }, // paid in October only
    { ...base, rowId: 'c', orderId: 'C', meta: { 'Order item ID': 'C' } }, // no date at all — kept
  ];
  const plain = { ...orderIdH, mappedFrom: { sheetHeaders: ['Order item ID'] } };
  const out = resolveTransactionRows({ headers: [plain] }, { canonicalRows: rows, everyRow: true, rowKeyIds: null, dateFrom: '2026-11-01', dateTo: '2026-11-30' });
  assert.deepEqual(out.rows.map((r) => r.cells[plain.id].raw).sort(), ['A', 'C']);
});

// ── the manual mapper's column guesses ────────────────────────────────────

test('Meesho\'s Orders file: "Reason for Credit Entry" is its status', () => {
  const header = ['Reason for Credit Entry', 'Sub Order No', 'Order Date', 'SKU', 'Quantity'];
  const mapping = guessMapping(header);
  assert.equal(mapping.status, 'Reason for Credit Entry');
  const manual = getPlatform('manual');
  const statusOf = (v) => manual.toCanonical({ 'Reason for Credit Entry': v, 'Sub Order No': 'M1', 'Order Date': '2026-11-01', SKU: 'S1', Quantity: 1 }, { ...mapping, orderId: 'Sub Order No' }).status;
  assert.equal(statusOf('CANCELLED'), STATUS.CANCELLED);
  assert.equal(statusOf('RTO_COMPLETE'), STATUS.RTO);
  assert.equal(statusOf('DELIVERED'), STATUS.DELIVERED);
});

test('a sheet\'s own "Status" column still wins over the Meesho one', () => {
  assert.equal(guessMapping(['Reason for Credit Entry', 'Order Status']).status, 'Order Status');
});

test('Myntra\'s return reports: "order_created_date" is the order date; "Payment Date" the date paid', () => {
  assert.equal(guessMapping(['order_release_id', 'order_created_date', 'return_created_date']).orderDate, 'order_created_date');
  assert.equal(guessMapping(['Order Date', 'order_created_date']).orderDate, 'Order Date');
  assert.equal(guessMapping(['Order item ID', 'Payment Date']).settlementDate, 'Payment Date');
});
